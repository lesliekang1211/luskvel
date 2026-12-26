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
	if len(os.Args) == 2 && (os.Args[1] == "migrate" || os.Args[1] == "backup" || os.Args[1] == "cleanup") {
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
		srv := remote.Server{Store: remote.Store{DB: db}, Bucket: remote.EnvironmentBucket(), Now: time.Now}
		switch os.Args[1] {
		case "backup":
			dst := os.Getenv("LUSKVEL_ARCHIVE_URL")
			if dst == "" || dst == dsn {
				log.Fatal("independent destination required")
			}
			dest, e := sql.Open("postgres", dst)
			if e != nil {
				log.Fatal("archive configuration")
			}
			defer dest.Close()
			job, end := context.WithTimeout(context.Background(), time.Hour)
			defer end()
			if srv.Archive(job, dest) != nil {
				log.Fatal("archive failed")
			}
			return
		case "cleanup":
			if srv.Cleanup(ctx) != nil {
				log.Fatal("cleanup failed")
			}
			return
		}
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
