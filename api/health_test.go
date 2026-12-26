package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestUnconfiguredRouting(t *testing.T) {
	t.Setenv("LUSKVEL_DATABASE_URL", "")
	for _, path := range []string{"/api/v1/read", "/oauth/authorize", "/api/health?p7=api/v1/read", "/api/health?p7=oauth/token"} {
		r := httptest.NewRecorder()
		Handler(r, httptest.NewRequest(http.MethodGet, path, nil))
		if r.Code != http.StatusServiceUnavailable || r.Header().Get("Cache-Control") != "no-store" {
			t.Fatal(path, r.Code)
		}
	}
}

func TestHTTP(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(Handler))
	defer srv.Close()
	for method, status := range map[string]int{"GET": 200, "HEAD": 200, "POST": 405} {
		req, e := http.NewRequest(method, srv.URL+"/api/health", nil)
		if e != nil {
			t.Fatal(e)
		}
		res, e := srv.Client().Do(req)
		if e != nil {
			t.Fatal(e)
		}
		body, e := io.ReadAll(res.Body)
		res.Body.Close()
		if e != nil || res.StatusCode != status || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatal(method, status, e)
		}
		if method == "GET" && string(body) != `{"protocol":1,"status":"ok"}` {
			t.Fatal("body")
		}
	}
}
