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
func TestCloudFailClosed(t *testing.T) {
	t.Setenv("K_SERVICE", "backend")
	for _, mode := range []string{"", "off", "unknown", "iap"} {
		t.Setenv("AUTH_MODE", mode)
		t.Setenv("IAP_AUDIENCE", "")
		if _, _, err := secureHandler(&Server{}); err == nil {
			t.Fatal(mode)
		}
	}
}
