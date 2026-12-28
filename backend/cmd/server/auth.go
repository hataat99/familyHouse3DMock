package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"familyhouse3dmock/backend/internal/store"
	"google.golang.org/api/idtoken"
)

func secureHandler(s *Server) (http.Handler, string, error) {
	web, err := staticHandler(os.Getenv("STATIC_DIR"))
	if err != nil {
		return nil, "", err
	}
	mode := os.Getenv("AUTH_MODE")
	if (mode == "" || mode == "off") && os.Getenv("K_SERVICE") == "" {
		// Without authentication, listen on this machine only. A local container must
		// set LISTEN_ADDR=0.0.0.0 and publish its port on the host's 127.0.0.1.
		addr := os.Getenv("LISTEN_ADDR")
		if addr == "" {
			addr = "127.0.0.1"
		}
		return withCORS(dispatch(web, s.routes())), addr, nil
	}
	aud, domain, project := os.Getenv("IAP_AUDIENCE"), os.Getenv("ALLOWED_EMAIL_DOMAINS"), os.Getenv("FIRESTORE_PROJECT")
	if mode != "iap" || aud == "" || strings.TrimSpace(domain) == "" || project == "" {
		return nil, "", errors.New("require AUTH_MODE=iap, IAP_AUDIENCE, ALLOWED_EMAIL_DOMAINS and FIRESTORE_PROJECT")
	}
	db, err := firestore.NewClient(context.Background(), project)
	if err != nil {
		return nil, "", err
	}
	return authenticated(s, web, db, aud, domain), "", nil
}

func authenticated(s *Server, web http.Handler, db *firestore.Client, aud, domain string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		jwt := r.Header.Get("X-Goog-IAP-JWT-Assertion")
		if jwt == "" {
			http.Error(w, "Unauthorized", 401)
			return
		}
		p, err := idtoken.Validate(r.Context(), jwt, aud)
		if err != nil || !allowed(p, domain) {
			http.Error(w, "Forbidden", 403)
			return
		}
		if !apiPath(r.URL.Path) {
			web.ServeHTTP(w, r)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/api/health" {
			s.handleHealth(w, r)
			return
		}
		copyServer := *s
		if r.URL.Path != "/api/layout" && r.URL.Path != "/api/perspectives" && r.URL.Path != "/api/validate" {
			key := fmt.Sprintf("%x", sha256.Sum256([]byte(p.Subject)))
			workspace, err := store.OpenWorkspace(r.Context(), db, key)
			if err != nil {
				s.fail(w, err)
				return
			}
			copyServer.store = workspace
		} else {
			copyServer.store = nil
		}
		copyServer.routes().ServeHTTP(w, r)
	})
}

func allowed(p *idtoken.Payload, domains string) bool {
	now := time.Now().Unix()
	if p == nil || p.Issuer != "https://cloud.google.com/iap" || p.Subject == "" || p.IssuedAt <= 0 || p.IssuedAt > now+30 || p.Expires <= now {
		return false
	}
	email, _ := p.Claims["email"].(string)
	name, domain, ok := strings.Cut(email, "@")
	if !ok || name == "" || domain == "" || strings.Contains(domain, "@") {
		return false
	}
	for _, d := range strings.Split(domains, ",") {
		if strings.EqualFold(domain, strings.TrimSpace(d)) {
			return true
		}
	}
	return false
}
