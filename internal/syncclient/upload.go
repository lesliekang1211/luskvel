package syncclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"luskvel/internal/remote"
	"net/http"
	"net/url"
)

type Limit struct{ Auto, Max int64 }

func (l Limit) Policy(n int64) string {
	if l.Auto == 0 && l.Max == 0 {
		l = Limit{50 << 20, 1 << 30}
	}
	if n <= 0 || l.Auto < 0 || l.Max < l.Auto || n > l.Max || n > 1<<30 {
		return "local"
	}
	if n > l.Auto {
		return "confirm"
	}
	return "auto"
}

// Spool is a local SQLite journal of ciphertext. The source path and name are
// never used as an object key. Stage fully before issuing any ticket.
func (q Queue) Prepare(ctx context.Context, doc string, rev int64, src io.Reader, n int64, limit Limit, confirmed bool) (string, error) {
	policy := limit.Policy(n)
	if policy == "local" || policy == "confirm" && !confirmed {
		return "", remote.ErrDenied
	}
	tx, e := q.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS spool(upload TEXT,num INTEGER,metadata TEXT,body BLOB,PRIMARY KEY(upload,num))"); e != nil {
		return "", e
	}
	p := remote.Part{Document: doc, Version: rev, Upload: remote.Token(), Count: int((n + remote.Chunk - 1) / remote.Chunk)}
	for i := 0; i < p.Count; i++ {
		b := make([]byte, min(n, remote.Chunk))
		if _, e = io.ReadFull(src, b); e != nil {
			return "", e
		}
		p.Number = i
		cipher, e := q.Key.Encrypt(fmt.Sprintf("asset/%s/%d", p.Upload, i), b)
		clear(b)
		if e != nil {
			return "", e
		}
		p.Size = len(cipher)
		p.Hash = remote.Digest(string(cipher))
		raw, _ := json.Marshal(p)
		if _, e = tx.ExecContext(ctx, "INSERT INTO spool VALUES(?,?,?,?)", p.Upload, i, string(raw), cipher); e != nil {
			return "", e
		}
		n -= int64(len(b))
	}
	if _, e = io.ReadFull(src, make([]byte, 1)); e != io.EOF {
		return "", remote.ErrInvalid
	}
	return p.Upload, tx.Commit()
}
func (q Queue) Resume(ctx context.Context, c Client, id string, allowed func(remote.Part) bool) error {
	httpClient := *c.HTTP
	httpClient.Jar = nil
	httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for i := 0; ; i++ {
		var raw string
		var b []byte
		if e := q.DB.QueryRowContext(ctx, "SELECT metadata,body FROM spool WHERE upload=? AND num=?", id, i).Scan(&raw, &b); e != nil {
			return e
		}
		var p remote.Part
		if json.Unmarshal([]byte(raw), &p) != nil || p.Upload != id || p.Number != i || p.Hash != remote.Digest(string(b)) || !allowed(p) {
			return remote.ErrDenied
		}
		var t remote.Ticket
		if e := c.Post(ctx, "/api/v1/part", q.Device, p, &t); e != nil {
			return e
		}
		if !t.Done {
			u, e := url.Parse(t.URL)
			if e != nil || u.Scheme != "https" || u.User != nil || !allowed(p) {
				return remote.ErrDenied
			}
			req, e := http.NewRequestWithContext(ctx, "PUT", t.URL, bytes.NewReader(b))
			if e != nil {
				return remote.ErrInvalid
			}
			for _, k := range []string{"X-Amz-Checksum-Sha256", "Content-Type"} {
				if v := t.Headers.Get(k); v != "" {
					req.Header.Set(k, v)
				}
			}
			res, e := httpClient.Do(req)
			if e != nil {
				return fmt.Errorf("upload interrupted")
			}
			res.Body.Close()
			if res.StatusCode/100 != 2 {
				return fmt.Errorf("upload interrupted (%d)", res.StatusCode)
			}
			if !allowed(p) {
				return remote.ErrDenied
			}
			if e = c.Post(ctx, "/api/v1/confirm", q.Device, p, &t); e != nil {
				return e
			}
			if !t.Done {
				return remote.ErrConflict
			}
		}
		if i+1 == p.Count {
			if !allowed(p) {
				return remote.ErrDenied
			}
			if e := c.Post(ctx, "/api/v1/complete", q.Device, p, new(any)); e != nil {
				return e
			}
			_, e := q.DB.ExecContext(ctx, "DELETE FROM spool WHERE upload=?", id)
			return e
		}
	}
}
