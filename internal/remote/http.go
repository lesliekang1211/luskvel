package remote

import (
	"database/sql"
	"encoding/json"
	"errors"
	"html/template"
	"io"
	"net/http"
	"net/url"
	"strings"
)

var consent = template.Must(template.New("pair").Parse(`<!doctype html><html lang="zh"><meta charset="utf-8"><title>Luskvel 设备授权</title>
<h1>绑定本机 Luskvel</h1><p>请仅在刚刚从自己的电脑发起绑定时继续。无需输入笔记主密码。</p>
<form method="post" action="/oauth/authorize">
<input type="hidden" name="csrf" value="{{.CSRF}}"><input type="hidden" name="challenge" value="{{.Challenge}}"><input type="hidden" name="state" value="{{.State}}"><input type="hidden" name="redirect_uri" value="{{.Callback}}">
<p><label>登录密码 <input type="password" name="password" autocomplete="current-password" required></label></p>
<p><label>动态口令或一次性恢复码 <input name="otp" autocomplete="one-time-code" required></label></p>
<p><label><input type="checkbox" name="replace">确认接替旧主机并撤销其同步权限</label></p>
<button>授权这台电脑</button></form></html>`))

func cookie(r *http.Request, name string) string {
	c, e := r.Cookie("__Host-" + name)
	if e != nil {
		return ""
	}
	return c.Value
}
func setCookie(w http.ResponseWriter, name, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "__Host-" + name, Value: value, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: age})
}
func decode(r *http.Request, dst any) error {
	if strings.Split(r.Header.Get("Content-Type"), ";")[0] != "application/json" {
		return ErrInvalid
	}
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if dec.Decode(dst) != nil || dec.Decode(new(any)) != io.EOF {
		return ErrInvalid
	}
	return nil
}
func (s Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' http://127.0.0.1:*")
	if "https://"+r.Host != s.Origin || s.Origin == "" {
		w.WriteHeader(403)
		return
	}
	ctx := r.Context()
	limit := int64(16384)
	if r.URL.Path == "/api/v1/commit" {
		limit = MaxCommitBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	var result any
	var err error
	switch r.URL.Path {
	case "/oauth/authorize":
		if r.Method != "GET" && r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		if r.ParseForm() != nil {
			w.WriteHeader(400)
			return
		}
		v := r.URL.Query()
		if r.Method == "POST" {
			v = r.PostForm
		}
		p := Pair{v.Get("challenge"), v.Get("redirect_uri"), v.Get("state"), v.Get("replace") == "on"}
		if !p.valid() {
			w.WriteHeader(400)
			return
		}
		if r.Method == "GET" {
			if v.Get("code_challenge_method") != "S256" {
				w.WriteHeader(400)
				return
			}
			nonce := Token()
			setCookie(w, "consent", nonce, 300)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_ = consent.Execute(w, struct {
				Pair
				CSRF string
			}{p, nonce})
			return
		}
		if v.Get("csrf") == "" || v.Get("csrf") != cookie(r, "consent") || r.Header.Get("Origin") != s.Origin {
			w.WriteHeader(403)
			return
		}
		var grant Grant
		grant, err = s.Authorize(ctx, p, v.Get("password"), v.Get("otp"))
		if err == nil {
			setCookie(w, "consent", "", -1)
			setCookie(w, "session", grant.Session, 1800)
			setCookie(w, "csrf", grant.CSRF, 1800)
			http.Redirect(w, r, p.Callback+"?"+url.Values{"state": {p.State}, "code": {grant.Code}}.Encode(), 303)
			return
		}
	case "/oauth/token":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var x Exchange
		if err = decode(r, &x); err == nil {
			result, err = s.Exchange(ctx, x)
		}
	case "/api/v1/part", "/api/v1/confirm", "/api/v1/complete":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var p Part
		if err = decode(r, &p); err == nil {
			if r.URL.Path == "/api/v1/complete" {
				err = s.Complete(ctx, device(r), p.Upload)
			} else {
				result, err = s.Part(ctx, device(r), p, r.URL.Path == "/api/v1/confirm")
			}
		}
	case "/api/v1/commit":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var b Batch
		if err = decode(r, &b); err == nil {
			result, err = s.Commit(ctx, device(r), b)
		}
	case "/api/v1/receipt":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var query struct {
			Op     string
			Cancel bool
		}
		if err = decode(r, &query); err == nil {
			result, err = s.Status(ctx, device(r), query.Op, query.Cancel)
		}
	case "/api/v1/read":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var read ReadRequest
		if err = decode(r, &read); err == nil {
			result, err = s.readPrivate(r, read)
		}
	case "/api/v1/trust":
		if r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		var req struct{ Op, Trust string }
		if err = decode(r, &req); err == nil {
			result, err = s.trustBrowser(r, req.Op, req.Trust)
		}
	case "/api/v1/login":
		if r.Method != "POST" || r.Header.Get("Origin") != s.Origin {
			w.WriteHeader(403)
			return
		}
		var req struct{ Password, OTP string }
		if err = decode(r, &req); err == nil {
			var g Grant
			g, err = s.Authorize(ctx, Pair{}, req.Password, req.OTP)
			if err == nil {
				setCookie(w, "session", g.Session, 1800)
				setCookie(w, "csrf", g.CSRF, 1800)
				result = map[string]string{"csrf": g.CSRF}
			}
		}
	case "/api/v1/session":
		if r.Method != "GET" {
			w.WriteHeader(405)
			return
		}
		err = s.checkSession(r)
		if err == nil {
			result = map[string]string{"csrf": cookie(r, "csrf")}
		}
	case "/api/v1/logout", "/api/v1/revoke":
		if r.Method != "POST" || r.Header.Get("Origin") != s.Origin {
			w.WriteHeader(403)
			return
		}
		action := strings.TrimPrefix(r.URL.Path, "/api/v1/")
		err = s.Session(ctx, cookie(r, "session"), r.Header.Get("X-CSRF-Token"), action)
		if err == nil && action == "logout" {
			setCookie(w, "session", "", -1)
			setCookie(w, "csrf", "", -1)
		}
	default:
		w.WriteHeader(404)
		return
	}
	reply(w, result, err)
}
func (s Server) checkSession(r *http.Request) error {
	return s.write(r.Context(), func(_ *sql.Tx, o *owner) error {
		if !match(o.Session, cookie(r, "session")) || !match(o.CSRF, cookie(r, "csrf")) || o.SessionExpiry <= s.Now().Unix() {
			return ErrDenied
		}
		return nil
	})
}
func reply(w http.ResponseWriter, result any, err error) {
	if err != nil {
		status := 503
		switch {
		case errors.Is(err, ErrDenied):
			status = 401
		case errors.Is(err, ErrInvalid):
			status = 400
		case errors.Is(err, ErrConflict):
			status = 409
		case errors.Is(err, ErrLimited):
			status = 429
			w.Header().Set("Retry-After", "60")
		}
		w.WriteHeader(status)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(result)
}
