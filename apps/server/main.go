// Local-only entry for exercising the same stateless probe as the Vercel function.
package main

import (
	"context"
	"database/sql"
	"log"
	"luskvel/api"
	"luskvel/internal/remote"
	"net/http"
	"os"
	"time"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "migrate" {
		dsn := os.Getenv("LUSKVEL_DATABASE_URL")
		if dsn == "" {
			log.Fatal("missing remote database")
		}
		db, e := sql.Open("postgres", dsn)
		if e != nil {
			log.Fatal("invalid database")
		}
		defer db.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		if remote.Migrate(ctx, db) != nil {
			log.Fatal("migration failed")
		}
		return
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", api.Handler)
	srv := http.Server{Addr: "127.0.0.1:8787", Handler: mux, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
