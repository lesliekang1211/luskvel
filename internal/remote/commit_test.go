package remote_test

import (
	"context"
	"database/sql"
	"errors"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"net/http/httptest"
	"testing"
)

func TestOversizeBeforeSend(t *testing.T) {
	ctx := t.Context()
	db, e := sql.Open("sqlite", ":memory:")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	q := syncclient.Queue{DB: db, Device: remote.Credentials{Epoch: 1}, Key: envelope.Key{1}}
	id := remote.Digest("synthetic")
	// Base64, encryption and the JSON envelope push this over the wire limit.
	if _, e = q.Stage(ctx, map[string][]byte{id: make([]byte, remote.MaxCommitBytes*3/4)}); e != syncclient.ErrOversize {
		t.Fatal(e)
	}
	if e = q.Send(ctx, nil, nil); e != nil {
		t.Fatal(e)
	}
	plan, e := q.Stage(ctx, map[string][]byte{id: []byte("small")})
	if e != nil || plan.Waiting || plan.Upload != 1 {
		t.Fatal(plan, e)
	}
}

type outage struct {
	syncclient.Client
	lost bool
	sent remote.Batch
}

func (w *outage) Post(ctx context.Context, path string, c remote.Credentials, in, out any) error {
	if b, ok := in.(remote.Batch); ok {
		w.sent = b
	}
	e := w.Client.Post(ctx, path, c, in, out)
	if e == nil && w.lost {
		w.lost = false
		return errors.New("offline")
	}
	return e
}
func authorized(t *testing.T) (*remote.Server, syncclient.Client, remote.Credentials, remote.Grant) {
	t.Helper()
	s, _ := server(t)
	srv := httptest.NewUnstartedServer(&s)
	s.Origin = "https://" + srv.Listener.Addr().String()
	srv.StartTLS()
	t.Cleanup(srv.Close)
	verifier := remote.Token()
	p := remote.Pair{Challenge: remote.Digest(verifier), Callback: "http://127.0.0.1:9000/callback", State: remote.Token()}
	g, e := s.Authorize(t.Context(), p, "synthetic", "synthetic-recovery-one")
	if e != nil {
		t.Fatal(e)
	}
	c, e := s.Exchange(t.Context(), remote.Exchange{Code: g.Code, Verifier: verifier, Callback: p.Callback})
	if e != nil {
		t.Fatal(e)
	}
	return &s, syncclient.Client{Origin: srv.URL, HTTP: srv.Client()}, c, g
}
func TestDurable(t *testing.T) {
	ctx := t.Context()
	s, client, c, g := authorized(t)
	wire := outage{Client: client, lost: true}
	file := t.TempDir() + "/queue.db"
	db, e := sql.Open("sqlite", file)
	if e != nil {
		t.Fatal(e)
	}
	_, k, _, _ := envelope.NewVault("合成密码")
	q := syncclient.Queue{DB: db, Device: c, Key: k}
	id := remote.Token()
	items := map[string][]byte{id: []byte("合成正文")}
	if p, e := q.Stage(ctx, items); e != nil || p.Upload != 1 {
		t.Fatal(e, p)
	}
	if e = q.Send(ctx, &wire, items); e == nil {
		t.Fatal("lost response")
	}
	db.Close()
	db, e = sql.Open("sqlite", file)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	q.DB = db
	if e = q.Send(ctx, &wire, items); e != nil {
		t.Fatal("reconcile", e)
	}
	if e = q.CheckKnown(ctx, nil); e != syncclient.ErrCompare {
		t.Fatal("missing restored document", e)
	}
	old := wire.sent
	if r, e := s.Commit(ctx, c, old); e != nil || r.Seq != 1 {
		t.Fatal("duplicate", e)
	}
	old.Changes[0].Cipher[0] ^= 1
	if _, e = s.Commit(ctx, c, old); e != remote.ErrConflict {
		t.Fatal("id reuse", e)
	}
	old.Op = remote.Token()
	if _, e = s.Commit(ctx, c, old); e != remote.ErrConflict {
		t.Fatal("out of order", e)
	}
	items[id] = []byte("pending secret")
	if _, e = q.Stage(ctx, items); e != nil {
		t.Fatal(e)
	}
	if e = q.Send(ctx, &wire, nil); e != syncclient.ErrPreview {
		t.Fatal("stale policy", e)
	}
	if p, e := q.Stage(ctx, nil); e != nil || p.Erase != 1 || p.Upload != 0 {
		t.Fatal("cleanup", e, p)
	}
	if e = q.Send(ctx, &wire, nil); e != nil {
		t.Fatal(e)
	}
	var payload string
	if e = s.DB.QueryRow("SELECT payload FROM p7_objects WHERE id=$1", id).Scan(&payload); e != nil || payload != "" {
		t.Fatal("not deleted")
	}
	if e = s.Session(ctx, g.Session, g.CSRF, "revoke"); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Commit(ctx, c, old); e != remote.ErrDenied {
		t.Fatal("revoked", e)
	}
	q.Device.Epoch++
	if _, e = q.Stage(ctx, items); e != syncclient.ErrCompare {
		t.Fatal("restore replay", e)
	}
}
func TestCompare(t *testing.T) {
	for _, v := range [][4]string{{"a", "a", "b", "download"}, {"a", "b", "a", "upload"}, {"a", "b", "c", "conflict"}, {"", "", "b", "review"}, {"a", "", "b", "review"}, {"a", "b", "b", "equal"}} {
		if syncclient.Compare(v[0], v[1], v[2]) != v[3] {
			t.Fatal(v)
		}
	}
}

func TestFence(t *testing.T) {
	s, _, c, _ := authorized(t)
	ctx := t.Context()
	op := remote.Batch{Op: remote.Token(), Epoch: c.Epoch, Changes: []remote.Mutation{{ID: remote.Token(), Cipher: make([]byte, 50)}}}
	if r, e := s.Status(ctx, c, op.Op, true); e != nil || r.Seq != -1 {
		t.Fatal(e)
	}
	if _, e := s.Commit(ctx, c, op); e != remote.ErrConflict {
		t.Fatal("cancelled operation accepted")
	}
	op.Op = remote.Token()
	op.Changes = append(op.Changes, remote.Mutation{ID: remote.Token(), Base: 1, Delete: true})
	if _, e := s.Commit(ctx, c, op); e != remote.ErrConflict {
		t.Fatal("base conflict missing")
	}
	var n int
	if e := s.DB.QueryRow("SELECT count(*) FROM p7_objects").Scan(&n); e != nil || n != 0 {
		t.Fatal("partial commit", e)
	}
}
