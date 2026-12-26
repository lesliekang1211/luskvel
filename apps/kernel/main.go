package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"luskvel/internal/backup"
	"luskvel/internal/execution"
	"luskvel/internal/transport"
	"luskvel/internal/workspace"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type object = map[string]any
type request struct {
	JSONRPC, Method, ID string
	Params              struct {
		Major, Format, MaxBytes int
		workspace.Document
		Dataset                   workspace.Dataset
		Version                   int64
		Item                      workspace.LibraryItem
		Query                     workspace.Search
		Target, Block, Code, Slot string
		TargetRev                 int64
		Position                  int
		Kind                      string
		Selected                  []string
		Op, Key, Name, Path       string
		Days                      int
	}
}
type kernel struct {
	store    *workspace.Store
	sessions map[string]*execution.Session
	busy     sync.Map
	cancel   context.CancelFunc
	wg       sync.WaitGroup
	out      sync.Mutex
	seq      int
}

func (k *kernel) send(msg object) error {
	k.out.Lock()
	defer k.out.Unlock()
	msg["jsonrpc"] = "2.0"
	return transport.Write(os.Stdout, msg)
}
func (k *kernel) close() {
	k.cancel()
	k.wg.Wait()
	for _, s := range k.sessions {
		s.Close()
	}
	if k.store != nil {
		k.store.Close()
	}
}
func failure(code int, message string) object { return object{"code": code, "message": message} }
func classify(e error) object {
	switch {
	case errors.Is(e, workspace.ErrConflict):
		return failure(-32001, "revision conflict")
	case errors.Is(e, workspace.ErrInvalid):
		return failure(-32602, "invalid params")
	case errors.Is(e, workspace.ErrLocked):
		return failure(-32004, "workspace locked")
	case errors.Is(e, sql.ErrNoRows):
		return failure(-32004, "missing document")
	default:
		return failure(-32005, "storage failure")
	}
}
func main() {
	if len(os.Args) == 2 && os.Args[1] == "--backup" {
		var q backup.Request
		if json.NewDecoder(os.Stdin).Decode(&q) != nil {
			os.Exit(1)
		}
		r, e := backup.Run(q, time.Now())
		if e != nil {
			os.Exit(1)
		}
		if json.NewEncoder(os.Stdout).Encode(r) != nil {
			os.Exit(1)
		}
		return
	}
	ctx := context.Background()
	runCtx, cancel := context.WithCancel(ctx)
	k := kernel{cancel: cancel, sessions: map[string]*execution.Session{}}
	defer k.close()
	ready := false
	var cancelSearch context.CancelFunc
	for {
		var q request
		if transport.Read(os.Stdin, &q) != nil || q.JSONRPC != "2.0" || q.ID == "" {
			return
		}
		p := q.Params
		r := object{"id": q.ID}
		var changed []string
		var e error
		switch {
		case q.Method == "system.hello":
			ready = p.Major == 2 && p.Format == 2 && p.MaxBytes == transport.Max
			if !ready {
				r["error"] = failure(-32001, "version conflict")
			} else {
				r["result"] = object{"major": 2, "minor": 3, "format": 2, "maxBytes": transport.Max, "features": []string{"tree.list", "doc.create", "doc.open", "doc.apply", "doc.move", "block.move", "run.start", "run.history", "run.read", "run.interrupt", "session.status", "session.restart", "run.event", "doc.changed", "system.shutdown", "doc.read", "edge.list", "edge.add", "edge.remove", "embed.detach", "block.copy", "journal", "asset.attach", "asset.export", "backup.snapshot", "search.run", "search.cancel", "library", "dataset"}}
			}
		case !ready:
			r["error"] = failure(-32002, "hello required")
		case q.Method == "system.shutdown":
			if p.Target == "wait" {
				k.wg.Wait()
			}
			k.send(object{"id": q.ID, "result": true})
			return
		case q.Method == "tree.list" && len(os.Args) >= 2:
			if k.store == nil {
				root := os.Args[1]
				k.store, e = workspace.Open(ctx, root, filepath.Join(filepath.Dir(root), "prototype.db"))
			}
			if e == nil {
				r["result"], e = k.store.Tree(ctx)
			}
		case k.store == nil:
			r["error"] = failure(-32004, "workspace not open")
		default:
			m := workspace.Move{ID: p.ID, Rev: p.Rev, Target: p.Target, TargetRev: p.TargetRev, Position: p.Position, Block: p.Block}
			switch q.Method {
			case "search.cancel", "search.run":
				if cancelSearch != nil {
					cancelSearch()
				}
				if q.Method == "search.cancel" {
					r["result"] = true
					break
				}
				var searchCtx context.Context
				searchCtx, cancelSearch = context.WithTimeout(runCtx, 20*time.Second)
				k.wg.Add(1)
				go func(job request, c context.Context, stop context.CancelFunc) {
					defer k.wg.Done()
					defer stop()
					result, err := k.store.Search(c, job.Params.Query)
					if err != nil {
						k.send(object{"id": job.ID, "error": classify(err)})
						return
					}
					k.send(object{"id": job.ID, "result": result})
				}(q, searchCtx, cancelSearch)
				continue
			case "backup.snapshot":
				e = k.store.Snapshot(ctx, p.Path)
				r["result"] = true
			case "dataset":
				r["result"], e = k.store.Dataset(ctx, p.Op, p.Dataset, p.Version)
			case "library":
				var result workspace.LibraryResult
				result, e = k.store.Library(ctx, p.Op, p.Item)
				r["result"] = result
				if result.Active != "" {
					changed = []string{result.Active}
				}
			case "journal":
				var result workspace.JournalResult
				result, e = k.store.Journal(ctx, workspace.JournalRequest{ID: p.ID, Rev: p.Rev, Op: p.Op, Key: p.Key, Name: p.Name, Days: p.Days, Block: p.Block, Selected: p.Selected})
				r["result"] = result
				if result.Active != "" {
					changed = []string{p.ID, result.Active}
				}
			case "asset.attach":
				e = k.store.Attach(ctx, m, p.Path)
				r["result"] = true
				changed = []string{p.ID}
			case "asset.export":
				e = k.store.ExportAsset(ctx, p.Key, p.Path)
				r["result"] = true
			case "doc.read":
				r["result"], e = k.store.Read(ctx, p.ID)
			case "edge.list":
				r["result"], e = k.store.Edges(ctx, p.ID)
			case "edge.add", "edge.remove", "embed.detach":
				if q.Method == "edge.add" {
					e = k.store.Link(ctx, m, p.Kind)
				} else {
					e = k.store.Unlink(ctx, m, q.Method == "embed.detach")
				}
				r["result"] = true
				changed = []string{p.ID}
			case "block.copy":
				var copies workspace.Copies
				copies, e = k.store.Copy(ctx, m, p.Selected)
				r["result"] = copies
				changed = []string{copies.ID}
			case "doc.open":
				r["result"], e = k.store.Select(ctx, p.ID)
			case "doc.create":
				var id string
				id, e = k.store.Create(ctx, p.Parent, p.Title)
				r["result"] = id
				changed = []string{id}
			case "doc.apply":
				r["result"], e = k.store.Apply(ctx, p.Document)
				changed = []string{p.ID}
			case "doc.move":
				e = k.store.MoveDoc(ctx, m)
				r["result"] = true
				changed = []string{p.ID}
			case "block.move":
				e = k.store.MoveBlock(ctx, m)
				r["result"] = true
				changed = []string{p.ID, p.Target}
			case "run.read":
				r["result"], e = k.store.ReadRun(ctx, p.ID, p.Slot, p.Key)
			case "run.history":
				r["result"], e = k.store.RunHistory(ctx, p.ID, p.Slot, p.Op, p.Key, p.Position)
			case "run.interrupt":
				interrupt, found := k.busy.Load(p.ID)
				if found {
					select {
					case interrupt.(chan struct{}) <- struct{}{}:
					default:
					}
				}
				r["result"] = found
			case "session.status":
				_, busy := k.busy.Load(p.ID)
				token := ""
				if sess := k.sessions[p.ID]; sess != nil && !sess.Lost.Load() {
					token = sess.Token
				}
				r["result"] = object{"active": token != "", "running": busy, "token": token}
			case "session.restart":
				if _, busy := k.busy.Load(p.ID); busy {
					r["error"] = failure(-32006, "session busy")
					break
				}
				if s := k.sessions[p.ID]; s != nil {
					delete(k.sessions, p.ID)
					k.wg.Add(1)
					go func() { defer k.wg.Done(); s.Close() }()
				}
				r["result"] = true
			case "run.start":
				if _, e = k.store.Read(ctx, p.ID); e != nil {
					break
				}
				if _, loaded := k.busy.LoadOrStore(p.ID, make(chan struct{}, 1)); loaded {
					r["error"] = failure(-32006, "session busy")
					break
				}
				if k.sessions[p.ID] == nil || k.sessions[p.ID].Lost.Load() {
					k.sessions[p.ID] = &execution.Session{Python: p.Path, Token: uuid.NewString()}
				} else if k.sessions[p.ID].Python != p.Path {
					k.busy.Delete(p.ID)
					r["error"] = failure(-32006, "restart required")
					break
				}
				k.wg.Add(1)
				sess := k.sessions[p.ID]
				sess.Ordinal++
				run := workspace.Run{ID: uuid.Must(uuid.NewV7()).String(), Doc: p.ID, Placement: p.Slot, Source: p.Block, Started: time.Now().UnixMilli(), Session: sess.Token, Ordinal: sess.Ordinal}
				if p.Block != "" {
					e = k.store.CheckCode(ctx, p.ID, p.Slot, p.Block, p.Code)
					if e == nil {
						e = k.store.BeginRun(ctx, run)
					}
					if e != nil {
						sess.Ordinal--
						k.wg.Done()
						k.busy.Delete(p.ID)
						break
					}
				}
				go k.execute(runCtx, q, sess, run)
				continue
			default:
				r["error"] = failure(-32601, "unknown method")
			}
		}
		if e != nil {
			delete(r, "result")
			r["error"] = classify(e)
		}
		if e == nil && len(changed) > 0 {
			k.seq++
			if k.send(object{"method": "doc.changed", "params": object{"seq": k.seq, "ids": changed}}) != nil {
				return
			}
		}
		if k.send(r) != nil {
			return
		}
	}
}
