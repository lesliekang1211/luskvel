package main

import (
	"context"
	"database/sql"
	"luskvel/internal/execution"
	"luskvel/internal/storage"
	"luskvel/internal/transport"
	"os"
)

type object = map[string]any

func main() {
	var session execution.Session
	defer session.Close()
	ready := false
	ctx := context.Background()
	var db *sql.DB
	defer func() {
		if db != nil {
			db.Close()
		}
	}()
	for {
		var q struct {
			JSONRPC, Method, ID string
			Params              struct {
				Major, Format, MaxBytes int
				Code                    string
				storage.Note
			}
		}
		if transport.Read(os.Stdin, &q) != nil {
			return
		}
		r := object{"jsonrpc": "2.0", "id": q.ID}
		if q.JSONRPC != "2.0" || q.ID == "" {
			return
		}
		switch {
		case q.Method == "system.hello":
			ready = q.Params.Major == 1 && q.Params.Format == 1 && q.Params.MaxBytes == transport.Max
			if ready {
				r["result"] = object{"major": 1, "minor": 0, "format": 1, "maxBytes": transport.Max, "features": []string{"doc.open", "doc.apply", "run.start"}}
			} else {
				r["error"] = object{"code": -32001, "message": "version conflict"}
			}
		case !ready:
			r["error"] = object{"code": -32002, "message": "hello required"}
		case q.Method == "run.start" && db != nil:
			value, e := session.Run(q.Params.Code)
			if e != nil {
				r["error"] = object{"code": -32003, "message": "python unavailable"}
			} else {
				r["result"] = value
			}
		case q.Method == "doc.open" && len(os.Args) == 2:
			var e error
			if db == nil {
				db, e = storage.Open(ctx, os.Args[1])
			}
			if e == nil {
				r["result"], e = storage.Load(ctx, db)
			}
			if e != nil {
				delete(r, "result")
				r["error"] = object{"code": -32004, "message": "open failed"}
			}
		case q.Method == "doc.apply":
			if db == nil || storage.Save(ctx, db, q.Params.Note) != nil {
				r["error"] = object{"code": -32005, "message": "save failed"}
			} else {
				r["result"] = q.Params.Rev + 1
			}
		default:
			r["error"] = object{"code": -32601, "message": "unknown method"}
		}
		if transport.Write(os.Stdout, r) != nil {
			return
		}
	}
}
