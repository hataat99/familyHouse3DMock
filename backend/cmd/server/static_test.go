package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

func TestBuiltFrontend(t *testing.T) {
	dir := os.Getenv("TEST_FRONTEND_DIST")
	if dir == "" {
		t.Skip("set TEST_FRONTEND_DIST to test a Vite build")
	}
	t.Setenv("STATIC_DIR", dir)
	t.Setenv("AUTH_MODE", "off")
	t.Setenv("K_SERVICE", "")
	h, _, err := secureHandler(&Server{})
	if err != nil {
		t.Fatal(err)
	}
	get := func(url string) string {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", url, nil))
		if w.Code != 200 || w.Body.Len() == 0 {
			t.Fatalf("%s: %d", url, w.Code)
		}
		return w.Body.String()
	}
	assets := regexp.MustCompile(`/assets/[^"]+`).FindAllString(get("/"), -1)
	if len(assets) == 0 {
		t.Fatal("missing Vite assets")
	}
	for _, asset := range assets {
		get(asset)
	}
}

func TestUnifiedService(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string]string{"index.html": "page", "assets/app.js": "script"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	web, err := staticHandler(dir)
	if err != nil {
		t.Fatal(err)
	}
	api := http.NewServeMux()
	api.HandleFunc("GET /api/test", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	local := dispatch(web, api)
	cloud := authenticated(&Server{}, web, nil, "test", "example.org")
	for _, tc := range []struct {
		url    string
		status int
		body   string
	}{
		{"/", 200, "page"}, {"/projects/1", 200, "page"}, {"/assets/app.js", 200, "script"},
		{"/assets/missing.js", 404, ""}, {"/assets/../index.html", 404, ""},
		{"/api/test", 204, ""}, {"/api/health", 404, ""}, {"/api", 404, ""},
	} {
		req := httptest.NewRequest("GET", tc.url, nil)
		w := httptest.NewRecorder()
		local.ServeHTTP(w, req)
		if w.Code != tc.status || (tc.status == 200 && (w.Body.String() != tc.body || w.Header().Get("Content-Security-Policy") == "")) {
			t.Errorf("%s: %v", tc.url, w)
		}
		w = httptest.NewRecorder()
		cloud.ServeHTTP(w, req)
		if w.Code != 401 {
			t.Errorf("%s: expected authentication", tc.url)
		}
	}
}
