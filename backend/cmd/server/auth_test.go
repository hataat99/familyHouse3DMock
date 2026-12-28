package main

import (
	"google.golang.org/api/idtoken"
	"testing"
	"time"
)

func TestAllowed(t *testing.T) {
	now := time.Now().Unix()
	p := &idtoken.Payload{Issuer: "https://cloud.google.com/iap", Subject: "user", IssuedAt: now, Expires: now + 60, Claims: map[string]any{"email": "a@example.org"}}
	if !allowed(p, "example.org") || allowed(p, "org") {
		t.Fatal("domain check")
	}
	p.Issuer = "invalid"
	if allowed(p, "example.org") {
		t.Fatal("issuer")
	}
	p.Issuer = "https://cloud.google.com/iap"
	p.Expires = now - 1
	if allowed(p, "example.org") {
		t.Fatal("expired")
	}
}

func TestLocalListenAddress(t *testing.T) {
	t.Setenv("K_SERVICE", "")
	t.Setenv("AUTH_MODE", "off")
	t.Setenv("STATIC_DIR", "")
	for env, want := range map[string]string{"": "127.0.0.1", "0.0.0.0": "0.0.0.0"} {
		t.Setenv("LISTEN_ADDR", env)
		if _, addr, err := secureHandler(&Server{}); err != nil || addr != want {
			t.Fatalf("LISTEN_ADDR=%q: addr=%q err=%v", env, addr, err)
		}
	}
}

func TestCloudFailClosed(t *testing.T) {
	t.Setenv("K_SERVICE", "backend")
	t.Setenv("LISTEN_ADDR", "0.0.0.0")
	for _, mode := range []string{"", "off", "unknown", "iap"} {
		t.Setenv("AUTH_MODE", mode)
		t.Setenv("IAP_AUDIENCE", "")
		if _, _, err := secureHandler(&Server{}); err == nil {
			t.Fatal(mode)
		}
	}
}
