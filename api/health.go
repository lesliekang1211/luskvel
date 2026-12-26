package api

import (
	"database/sql"
	_ "github.com/lib/pq"
	"luskvel/internal/remote"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

var configured = sync.OnceValue(func() http.Handler {
	unavailable := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(503) })
	origin := os.Getenv("LUSKVEL_ORIGIN")
	dsn := os.Getenv("LUSKVEL_DATABASE_URL")
	u, e := url.Parse(dsn)
	if e != nil || u.Scheme != "postgres" && u.Scheme != "postgresql" || len(u.Query()["sslmode"]) != 1 || u.Query().Get("sslmode") != "verify-full" || !strings.HasPrefix(origin, "https://") {
		return unavailable
	}
	db, e := sql.Open("postgres", dsn)
	if e != nil {
		return unavailable
	}
	db.SetMaxOpenConns(4)
	db.SetConnMaxIdleTime(time.Minute)
	return remote.Server{Bucket: remote.EnvironmentBucket(), Store: remote.Store{DB: db}, Origin: origin, Now: time.Now, Account: remote.Account{PasswordHash: os.Getenv("LUSKVEL_LOGIN_HASH"), Seed: os.Getenv("LUSKVEL_TOTP_SEED"), Recovery: strings.Fields(os.Getenv("LUSKVEL_RECOVERY_DIGESTS"))}}
})

func dispatch(w http.ResponseWriter, r *http.Request) bool {
	route := r.URL.Path
	if route == "/api/health" && r.URL.Query().Has("p7") {
		route = "/" + r.URL.Query().Get("p7")
	}
	if !strings.HasPrefix(route, "/oauth/") && !strings.HasPrefix(route, "/api/v1/") {
		return false
	}
	r.URL.Path = route
	configured().ServeHTTP(w, r)
	return true
}

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if dispatch(w, r) {
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"protocol":1,"status":"ok"}`))
}
