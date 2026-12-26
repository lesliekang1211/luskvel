package remote_test

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"luskvel/internal/workspace"
	"net/http"
	"testing"
)

func TestPrivateIndex(t *testing.T) {
	ctx := t.Context()
	s, c, creds, session := authorized(t)
	db, e := sql.Open("sqlite", ":memory:")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	packet, key, _, e := envelope.NewVault("only on client")
	if e != nil {
		t.Fatal(e)
	}
	q := syncclient.Queue{DB: db, Key: key, Device: creds}
	p := workspace.Projection{Notes: map[string]workspace.PrivateNote{"d": {Document: workspace.Document{Entry: workspace.Entry{ID: "d", Title: "合成机密"}}}}}
	syncNow := func() {
		data, e := syncclient.Indexed(p, packet)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = q.Stage(ctx, data); e != nil {
			t.Fatal(e)
		}
		if e = q.Send(ctx, c, data); e != nil {
			t.Fatal(e)
		}
	}
	syncNow()
	post := func(path string, input, result any, status int) {
		b, _ := json.Marshal(input)
		req, _ := http.NewRequest("POST", s.Origin+"/api/v1/"+path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", s.Origin)
		req.Header.Set("X-CSRF-Token", session.CSRF)
		req.AddCookie(&http.Cookie{Name: "__Host-session", Value: session.Session})
		res, e := c.HTTP.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		if res.StatusCode != status || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatal(path, res.StatusCode)
		}
		if result != nil {
			if e = json.NewDecoder(res.Body).Decode(result); e != nil {
				t.Fatal(e)
			}
		}
	}
	var token string
	post("trust", map[string]string{"Op": "trust"}, &token, 200)
	id := remote.Digest("index/d")
	query := remote.ReadRequest{IDs: []string{id}, Trust: token}
	var out remote.ReadResult
	post("read", query, &out, 200)
	if len(out.Items) != 1 || out.Items[id].Rev != 1 {
		t.Fatal("missing index")
	}
	var n int
	if e = s.DB.QueryRow("SELECT COUNT(*) FROM p7_objects WHERE payload LIKE '%合成机密%'").Scan(&n); e != nil || n != 0 {
		t.Fatal("plaintext")
	}
	var other string
	post("trust", map[string]string{"Op": "trust"}, &other, 200)
	post("trust", map[string]string{"Op": "forget", "Trust": token}, nil, 200)
	post("read", query, nil, 401)
	query.Trust = other
	post("read", query, nil, 200)
	post("trust", map[string]string{"Op": "forget-all"}, nil, 200)
	post("read", query, nil, 401)
	delete(p.Notes, "d")
	syncNow()
	query.Trust = ""
	query.Seq = 1
	post("read", query, nil, 409)
	query.Seq = 0
	var empty remote.ReadResult
	post("read", query, &empty, 200)
	if len(empty.Items) != 0 {
		t.Fatal("stale index")
	}
	post("trust", map[string]string{"Op": "trust"}, &query.Trust, 200)
	post("read", query, nil, 200)
	post("revoke", nil, nil, 200)
	post("read", query, nil, 401)
}
