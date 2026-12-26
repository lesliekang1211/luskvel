// Package syncclient owns desktop-only secrets and the PKCE loopback.
package syncclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"luskvel/internal/remote"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

var ErrBinding = errors.New("device binding failed")

type Client struct {
	Origin string
	HTTP   *http.Client
}

func (c Client) Post(ctx context.Context, path string, cred remote.Credentials, input, output any) error {
	origin, e := url.Parse(c.Origin)
	if e != nil || origin.Scheme != "https" || origin.Host == "" || "https://"+origin.Host != c.Origin {
		return ErrBinding
	}
	b, e := json.Marshal(input)
	if e != nil {
		return e
	}
	req, e := http.NewRequestWithContext(ctx, "POST", c.Origin+path, bytes.NewReader(b))
	if e != nil {
		return e
	}
	req.Header.Set("Content-Type", "application/json")
	if cred.Access != "" {
		req.Header.Set("Authorization", "Bearer "+cred.Access)
		req.Header.Set("X-Epoch", strconv.FormatInt(cred.Epoch, 10))
	}
	client := *c.HTTP
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, e := client.Do(req)
	if e != nil {
		return errors.New("service unavailable")
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 200:
		return json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(output)
	case 401, 403:
		return remote.ErrDenied
	case 409:
		return remote.ErrConflict
	case 429:
		return remote.ErrLimited
	case 400:
		return remote.ErrInvalid
	default:
		return errors.New("unexpected response")
	}
}
func (c Client) Bind(ctx context.Context, launch func(string) error) (remote.Credentials, error) {
	var out remote.Credentials
	origin, err := url.Parse(c.Origin)
	if err != nil || origin.Scheme != "https" || origin.Host == "" || "https://"+origin.Host != c.Origin {
		return out, ErrBinding
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return out, err
	}
	defer l.Close()
	callback := "http://" + l.Addr().String() + "/callback"
	verifier, state := remote.Token(), remote.Token()
	done := make(chan string, 1)
	srv := http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Method != "GET" || r.Host != l.Addr().String() || r.URL.Path != "/callback" || r.URL.Query().Get("state") != state || len(r.URL.Query().Get("code")) != 43 {
			w.WriteHeader(400)
			return
		}
		select {
		case done <- r.URL.Query().Get("code"):
			io.WriteString(w, "Return to Luskvel.")
		default:
			w.WriteHeader(409)
		}
	})}
	go srv.Serve(l)
	defer srv.Close()
	query := url.Values{"challenge": {remote.Digest(verifier)}, "code_challenge_method": {"S256"}, "redirect_uri": {callback}, "state": {state}}
	if e := launch(c.Origin + "/oauth/authorize?" + query.Encode()); e != nil {
		return out, ErrBinding
	}
	select {
	case code := <-done:
		err = c.Post(ctx, "/oauth/token", remote.Credentials{}, remote.Exchange{Code: code, Verifier: verifier, Callback: callback}, &out)
		return out, err
	case <-ctx.Done():
		return out, ctx.Err()
	}
}
