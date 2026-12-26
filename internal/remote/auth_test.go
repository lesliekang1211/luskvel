package remote_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/pquerna/otp/totp"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	_ "modernc.org/sqlite"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

const seed = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"

func server(t *testing.T) (remote.Server, *time.Time) {
	t.Helper()
	db, e := sql.Open("sqlite", t.TempDir()+"/synthetic.db")
	if e != nil {
		t.Fatal(e)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	if e = remote.Migrate(t.Context(), db); e != nil {
		t.Fatal(e)
	}
	now := time.Unix(2000000000, 0)
	return remote.Server{Store: remote.Store{DB: db}, Account: remote.Account{PasswordHash: remote.PasswordHash("synthetic"), Seed: seed, Recovery: []string{remote.Digest("synthetic-recovery-one")}}, Now: func() time.Time { return now }}, &now
}
func TestBrowser(t *testing.T) {
	s, now := server(t)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	srv := httptest.NewUnstartedServer(&s)
	s.Origin = "https://" + srv.Listener.Addr().String()
	srv.StartTLS()
	defer srv.Close()
	browser := srv.Client()
	browser.Jar, _ = cookiejar.New(nil)
	c := syncclient.Client{Origin: srv.URL, HTTP: srv.Client()}
	var csrf string
	launch := func(raw string) error {
		u, _ := url.Parse(raw)
		res, e := browser.Get(raw)
		if e != nil {
			t.Fatal(e)
		}
		res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatal("authorization", res.StatusCode)
		}
		v := u.Query()
		v.Set("csrf", res.Cookies()[0].Value)
		v.Set("password", "synthetic")
		otp, _ := totp.GenerateCode(seed, *now)
		v.Set("otp", otp)
		req, _ := http.NewRequest("POST", srv.URL+"/oauth/authorize", strings.NewReader(v.Encode()))
		req.Header.Set("Origin", srv.URL)
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r, e := browser.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		r.Body.Close()
		if r.StatusCode != 200 || r.Request.URL.Path != "/callback" {
			t.Fatal("redirect", r.StatusCode)
		}
		return nil
	}
	grant, e := c.Bind(ctx, launch)
	if e != nil || grant.Epoch != 1 {
		t.Fatal(e)
	}
	r, e := browser.Get(srv.URL + "/api/v1/session")
	if e != nil {
		t.Fatal(e)
	}
	var x map[string]string
	json.NewDecoder(r.Body).Decode(&x)
	r.Body.Close()
	csrf = x["csrf"]
	if csrf == "" {
		t.Fatal("no session")
	}
	for _, token := range []string{"bad", csrf} {
		req, _ := http.NewRequest("POST", srv.URL+"/api/v1/logout", nil)
		req.Header.Set("Origin", srv.URL)
		req.Header.Set("X-CSRF-Token", token)
		res, err := browser.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if (token == csrf) != (res.StatusCode == 200) {
			t.Fatal("csrf", res.StatusCode)
		}
	}
	rotated, e := s.Exchange(ctx, remote.Exchange{Refresh: grant.Refresh})
	if e != nil || rotated.Access == grant.Access {
		t.Fatal("logout revoked device", e)
	}
	if _, e = s.Exchange(ctx, remote.Exchange{Refresh: grant.Refresh}); e != remote.ErrDenied {
		t.Fatal("replay", e)
	}
	verifier := remote.Token()
	p := remote.Pair{Challenge: remote.Digest(verifier), Callback: "http://127.0.0.1:8000/callback", State: remote.Token(), Replace: true}
	otp, _ := totp.GenerateCode(seed, *now)
	if _, e = s.Authorize(ctx, p, "synthetic", otp); e != remote.ErrDenied {
		t.Fatal("totp reuse", e)
	}
	g, e := s.Authorize(ctx, p, "synthetic", "synthetic-recovery-one")
	if e != nil {
		t.Fatal(e)
	}
	request := remote.Exchange{Code: g.Code, Verifier: remote.Token(), Callback: p.Callback}
	if _, e = s.Exchange(ctx, request); e != remote.ErrDenied {
		t.Fatal("pkce", e)
	}
	request.Verifier = verifier
	next, e := s.Exchange(ctx, request)
	if e != nil || next.Epoch != 2 {
		t.Fatal("switch", e)
	}
	if _, e = s.Exchange(ctx, request); e != remote.ErrDenied {
		t.Fatal("code reuse")
	}
	if _, e = s.Exchange(ctx, remote.Exchange{Refresh: rotated.Refresh}); e != remote.ErrDenied {
		t.Fatal("old device")
	}
	if e = s.Session(ctx, g.Session, g.CSRF, "revoke"); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Exchange(ctx, remote.Exchange{Refresh: next.Refresh}); e != remote.ErrDenied {
		t.Fatal("not revoked")
	}
	*now = now.Add(30 * time.Second)
	fresh, _ := totp.GenerateCode(seed, *now)
	login, _ := http.NewRequest("POST", srv.URL+"/api/v1/login", strings.NewReader("{\"Password\":\"synthetic\",\"OTP\":\""+fresh+"\"}"))
	login.Header.Set("Origin", srv.URL)
	login.Header.Set("Content-Type", "application/json")
	resp, e := browser.Do(login)
	if e != nil {
		t.Fatal(e)
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatal("login", resp.StatusCode)
	}
	if _, e = s.Authorize(ctx, p, "synthetic", "synthetic-recovery-one"); e != remote.ErrDenied {
		t.Fatal("recovery reuse")
	}
	for range 4 {
		if _, e = s.Authorize(ctx, p, "wrong", "000000"); e != remote.ErrDenied {
			t.Fatal(e)
		}
	}
	if _, e = s.Authorize(ctx, p, "synthetic", "000000"); e != remote.ErrLimited {
		t.Fatal("limit", e)
	}
}
