package main

import (
	"fmt"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

func apiPath(p string) bool { return p == "/api" || strings.HasPrefix(p, "/api/") }

func dispatch(web, api http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if apiPath(r.URL.Path) {
			api.ServeHTTP(w, r)
			return
		}
		web.ServeHTTP(w, r)
	})
}

func staticHandler(dir string) (http.Handler, error) {
	if dir == "" {
		return http.NotFoundHandler(), nil
	}
	index := filepath.Join(dir, "index.html")
	if info, err := os.Stat(index); err != nil || !info.Mode().IsRegular() {
		return nil, fmt.Errorf("missing frontend entry: %s", index)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'")
		h.Set("Cache-Control", "private, no-cache")
		if r.Method != "GET" && r.Method != "HEAD" {
			h.Set("Allow", "GET, HEAD")
			w.WriteHeader(405)
			return
		}
		p := r.URL.Path
		if strings.Contains(p, "\\") || path.Clean(p) != p || apiPath(p) {
			http.NotFound(w, r)
			return
		}
		file := index
		if strings.HasPrefix(p, "/assets/") {
			name := strings.TrimPrefix(p, "/")
			if !filepath.IsLocal(name) {
				http.NotFound(w, r)
				return
			}
			file = filepath.Join(dir, name)
		} else if p == "/assets" || (p != "/index.html" && path.Ext(p) != "") {
			http.NotFound(w, r)
			return
		}
		f, err := os.Open(file)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		http.ServeContent(w, r, info.Name(), info.ModTime(), f)
	}), nil
}
