package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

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
