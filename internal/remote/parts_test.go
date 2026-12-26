package remote_test

import (
	"bytes"
	"context"
	"database/sql"
	"io"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type objectServer struct {
	sync.Mutex
	origin   string
	data     map[string][]byte
	attempts map[string]int
}

func (b *objectServer) Sign(ctx context.Context, p remote.Part, t time.Time) (remote.Ticket, error) {
	return remote.Ticket{URL: b.origin + "/" + p.Path()}, nil
}
func (b *objectServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.Lock()
	defer b.Unlock()
	if r.Method != "PUT" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
		w.WriteHeader(403)
		return
	}
	key := r.URL.Path[1:]
	b.attempts[key]++
	if strings.HasSuffix(key, "/1") && b.attempts[key] == 1 {
		w.WriteHeader(503)
		return
	}
	b.data[key], _ = io.ReadAll(r.Body)
}
func (b *objectServer) Check(ctx context.Context, p remote.Part) error {
	b.Lock()
	defer b.Unlock()
	if remote.Digest(string(b.data[p.Path()])) != p.Hash {
		return remote.ErrInvalid
	}
	return nil
}
func (b *objectServer) Delete(ctx context.Context, p remote.Part) error {
	b.Lock()
	defer b.Unlock()
	delete(b.data, p.Path())
	return nil
}
func TestParts(t *testing.T) {
	ctx := t.Context()
	l := syncclient.Limit{}
	for n, want := range map[int64]string{50 << 20: "auto", 50<<20 + 1: "confirm", 1 << 30: "confirm", 1<<30 + 1: "local"} {
		if l.Policy(n) != want {
			t.Fatal(n)
		}
	}
	s, c, cred, g := authorized(t)
	bucket := &objectServer{data: map[string][]byte{}, attempts: map[string]int{}}
	srv := httptest.NewTLSServer(bucket)
	defer srv.Close()
	bucket.origin = srv.URL
	s.Bucket = bucket
	id := remote.Token()
	batch := remote.Batch{Op: remote.Token(), Epoch: cred.Epoch, Changes: []remote.Mutation{{ID: id, Cipher: make([]byte, 50)}}}
	if _, e := s.Commit(ctx, cred, batch); e != nil {
		t.Fatal(e)
	}
	file := t.TempDir() + "/spool.db"
	db, e := sql.Open("sqlite", file)
	if e != nil {
		t.Fatal(e)
	}
	key := envelope.Key{1, 2, 3}
	q := syncclient.Queue{DB: db, Device: cred, Key: key}
	data := bytes.Repeat([]byte("synthetic-note|"), 650000)
	if _, e = q.Prepare(ctx, id, 1, bytes.NewReader(data), 1<<30, l, false); e != remote.ErrDenied {
		t.Fatal("confirmation")
	}
	upload, e := q.Prepare(ctx, id, 1, bytes.NewReader(data), int64(len(data)), l, false)
	if e != nil {
		t.Fatal(e)
	}
	allow := func(remote.Part) bool { return true }
	if e = q.Resume(ctx, c, upload, allow); e == nil {
		t.Fatal("missing simulated interruption")
	}
	db.Close()
	db, e = sql.Open("sqlite", file)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	q.DB = db
	if e = q.Resume(ctx, c, upload, allow); e != nil {
		t.Fatal(e)
	}
	path := "private/" + upload + "/0"
	if bucket.attempts[path] != 1 || len(bucket.data) != 2 || bytes.Contains(bucket.data[path], []byte("synthetic-note")) {
		t.Fatal("resume", bucket.attempts)
	}
	first := bucket.data[path]
	raw, e := key.Decrypt("asset/"+upload+"/0", bucket.data[path])
	if e != nil || !bytes.Equal(raw, data[:remote.Chunk]) {
		t.Fatal("ciphertext", e)
	}
	backup, e := sql.Open("sqlite", t.TempDir()+"/independent.db")
	if e != nil {
		t.Fatal(e)
	}
	defer backup.Close()
	day := s.Now().UTC().Format(time.DateOnly)
	if e = s.Archive(ctx, backup); e != nil {
		t.Fatal("archive", e)
	}
	batch.Base = 1
	batch.Op = remote.Token()
	batch.Changes[0] = remote.Mutation{ID: id, Base: 1, Delete: true}
	if _, e = s.Commit(ctx, cred, batch); e != nil {
		t.Fatal(e)
	}
	if s.Complete(ctx, cred, upload) == nil {
		t.Fatal("stale attach")
	}
	if e = s.Cleanup(ctx); e != nil || len(bucket.data) != 2 {
		t.Fatal("grant has not expired")
	}
	now := s.Now().Add(310 * time.Second)
	s.Now = func() time.Time { return now }
	if e = s.Cleanup(ctx); e != nil || len(bucket.data) != 0 {
		t.Fatal("cleanup", e)
	}
	if _, e = remote.RecoverIsolated(ctx, backup, day, 2, 1, nil); e != remote.ErrDenied {
		t.Fatal("stale restore")
	}
	parts := 0
	point, e := remote.RecoverIsolated(ctx, backup, day, 1, 1, func(p remote.Part, b []byte) error {
		if p.Number == 0 && !bytes.Equal(b, first) {
			t.Fatal("restore bytes")
		}
		parts++
		return nil
	})
	if e != nil || parts != 2 || point.Objects[id].Revision != 1 {
		t.Fatal("isolated restore", e)
	}
	if e = s.Session(ctx, g.Session, g.CSRF, "revoke"); e != nil {
		t.Fatal(e)
	}
	if e = s.Complete(ctx, cred, upload); e != remote.ErrDenied {
		t.Fatal("revocation")
	}
}
func TestPresign(t *testing.T) {
	t.Setenv("LUSKVEL_R2_ACCOUNT", strings.Repeat("a", 32))
	t.Setenv("LUSKVEL_R2_BUCKET", "isolated-synthetic")
	t.Setenv("LUSKVEL_R2_KEY", "example")
	t.Setenv("LUSKVEL_R2_SECRET", "synthetic-only")
	ticket, e := remote.EnvironmentBucket().Sign(t.Context(), remote.Part{Upload: remote.Token(), Hash: remote.Digest("synthetic"), Size: 128}, time.Now())
	if e != nil || !strings.Contains(ticket.URL, "X-Amz-Expires=300") || !strings.Contains(ticket.URL, "X-Amz-Signature=") || ticket.Headers.Get("X-Amz-Checksum-Sha256") == "" {
		t.Fatal("signature", e)
	}
}

func (b *objectServer) Read(ctx context.Context, p remote.Part) ([]byte, error) {
	b.Lock()
	defer b.Unlock()
	return b.data[p.Path()], nil
}
func TestDaily(t *testing.T) {
	s, now := server(t)
	ctx := t.Context()
	dest, e := sql.Open("sqlite", t.TempDir()+"/daily.db")
	if e != nil {
		t.Fatal(e)
	}
	defer dest.Close()
	start := now.UTC()
	for i := range 9 {
		*now = start.AddDate(0, 0, i)
		for range 2 {
			if e = s.Archive(ctx, dest); e != nil {
				t.Fatal(e)
			}
		}
	}
	var n int
	var day string
	if e = dest.QueryRow("SELECT COUNT(*),min(day) FROM private_history").Scan(&n, &day); e != nil || n != 7 || day != start.AddDate(0, 0, 2).Format(time.DateOnly) {
		t.Fatal(n, day, e)
	}
	if _, e = remote.RecoverIsolated(ctx, dest, day, 0, 0, nil); e != remote.ErrDenied {
		t.Fatal("missing watermark")
	}
}
