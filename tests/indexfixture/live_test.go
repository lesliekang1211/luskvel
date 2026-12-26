package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"flag"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/pquerna/otp/totp"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"luskvel/internal/workspace"
)

var browser = flag.Bool("browser", false, "run the built SDK in isolated Electron")

func TestLive(t *testing.T) {
	if !*browser {
		t.Skip("pnpm sdk builds the browser example first")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	database := func() *sql.DB {
		db, e := sql.Open("sqlite", ":memory:")
		must(e)
		db.SetMaxOpenConns(1)
		t.Cleanup(func() { db.Close() })
		return db
	}
	now := time.Unix(2000000000, 0)
	const seed = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
	const password = "synthetic-login"
	otp, e := totp.GenerateCode(seed, now)
	must(e)
	once := remote.Token()
	s := remote.Server{Store: remote.Store{DB: database()}, Account: remote.Account{Seed: seed, PasswordHash: remote.PasswordHash(password), Recovery: []string{remote.Digest(once)}}, Now: func() time.Time { return now }}
	must(remote.Migrate(ctx, s.DB))
	dist := filepath.Join("..", "..", "examples", "web-sdk", "dist")
	html, e := os.ReadFile(filepath.Join(dist, "index.html"))
	must(e)
	assets := http.FileServer(http.Dir(dist))
	mux := http.NewServeMux()
	server := httptest.NewUnstartedServer(mux)
	s.Origin = "https://" + server.Listener.Addr().String()
	mux.Handle("/api/", s)
	mux.Handle("/assets/", assets)
	mux.HandleFunc("GET /fixture.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		fmt.Fprintf(w, "window.fixture={Password:%q, OTP:%q}", password, otp)
	})
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, strings.Replace(string(html), "connect-src 'none'", "connect-src 'self'", 1))
	})
	server.StartTLS()
	defer server.Close()
	v := remote.Token()
	pair := remote.Pair{Challenge: remote.Digest(v), State: remote.Token(), Callback: "http://127.0.0.1:12345/callback"}
	g, e := s.Authorize(ctx, pair, password, once)
	must(e)
	creds, e := s.Exchange(ctx, remote.Exchange{Code: g.Code, Verifier: v, Callback: pair.Callback})
	must(e)
	p, k, _, e := envelope.NewVault("合成主密码")
	must(e)
	q := syncclient.Queue{DB: database(), Device: creds, Key: k}
	client := syncclient.Client{HTTP: server.Client(), Origin: server.URL}
	notes := map[string]workspace.PrivateNote{}
	// Model 20 successive authorized additions. Each fits the HTTP limit.
	for i := 0; i < 1000; i++ {
		id := strconv.Itoa(i)
		doc := workspace.Document{Entry: workspace.Entry{ID: id, Title: "合成样本" + id}}
		for j := 0; j < 100; j++ {
			bid := id + "-" + strconv.Itoa(j)
			doc.Blocks = append(doc.Blocks, workspace.Block{ID: bid, Text: "光谱-" + bid})
		}
		notes[id] = workspace.PrivateNote{Document: doc}
		if (i+1)%50 != 0 {
			continue
		}
		objects, e := syncclient.Indexed(workspace.Projection{Notes: notes}, p)
		must(e)
		_, e = q.Stage(ctx, objects)
		must(e)
		must(q.Send(ctx, client, objects))
	}
	cmd := exec.CommandContext(ctx, "node", "scripts/desktop.cjs", "--sdk-live")
	cmd.Dir = filepath.Join("..", "..")
	cmd.Env = append(os.Environ(), "LUSKVEL_TEST_ORIGIN="+server.URL, "LUSKVEL_TEST_LEAF="+base64.StdEncoding.EncodeToString(server.Certificate().Raw))
	out, e := cmd.CombinedOutput()
	t.Log(string(out))
	must(e)
	if !strings.Contains(string(out), "PASS HTTPS") {
		t.Fatal("missing browser result")
	}
}
