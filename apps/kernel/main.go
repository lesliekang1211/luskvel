package main

import (
	"luskvel/internal/transport"
	"os"
)

type object = map[string]any

func main() {
	ready := false
	for {
		var q struct {
			JSONRPC, Method, ID string
			Params              struct{ Major, Format, MaxBytes int }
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
				r["result"] = object{"major": 1, "minor": 0, "format": 1, "maxBytes": transport.Max, "features": []string{}}
			} else {
				r["error"] = object{"code": -32001, "message": "version conflict"}
			}
		case !ready:
			r["error"] = object{"code": -32002, "message": "hello required"}
		default:
			r["error"] = object{"code": -32601, "message": "unknown method"}
		}
		if transport.Write(os.Stdout, r) != nil {
			return
		}
	}
}
