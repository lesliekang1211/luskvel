package remote

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base32"
	"encoding/base64"
	"github.com/pquerna/otp/totp"
	"golang.org/x/crypto/argon2"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var enc = base64.RawURLEncoding

func Token() string          { var b [32]byte; rand.Read(b[:]); return enc.EncodeToString(b[:]) }
func Digest(v string) string { b := sha256.Sum256([]byte(v)); return enc.EncodeToString(b[:]) }
func match(digest, raw string) bool {
	return raw != "" && subtle.ConstantTimeCompare([]byte(digest), []byte(Digest(raw))) == 1
}
func PasswordHash(password string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	return enc.EncodeToString(salt) + "." + enc.EncodeToString(argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32))
}

type Account struct {
	PasswordHash, Seed string
	Recovery           []string
}

func (a Account) verify(password, otp string, t time.Time, o *owner) bool {
	salt, ref, _ := strings.Cut(a.PasswordHash, ".")
	b, e := enc.DecodeString(salt)
	key, e2 := enc.DecodeString(ref)
	seed, e3 := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(a.Seed)
	if e != nil || e2 != nil || e3 != nil || len(seed) < 20 || len(b) != 16 || len(key) != 32 || password == "" || len(password) > 1024 {
		return false
	}
	if subtle.ConstantTimeCompare(key, argon2.IDKey([]byte(password), b, 3, 64*1024, 2, 32)) != 1 {
		return false
	}
	step := t.Unix() / 30
	if step > o.Step {
		code, e := totp.GenerateCode(a.Seed, t)
		if e == nil && subtle.ConstantTimeCompare([]byte(code), []byte(otp)) == 1 {
			o.Step = step
			return true
		}
	}
	for _, h := range a.Recovery {
		if len(otp) >= 20 && match(h, otp) && !o.Spent[h] {
			o.Spent[h] = true
			return true
		}
	}
	return false
}

type Server struct {
	Bucket Bucket
	Store
	Account Account
	Origin  string
	Now     func() time.Time
}
type Pair struct {
	Challenge, Callback, State string
	Replace                    bool
}

var opaque = regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")

func (p Pair) valid() bool {
	u, e := url.Parse(p.Callback)
	if e != nil {
		return false
	}
	port, e := strconv.Atoi(u.Port())
	return e == nil && port >= 1024 && port <= 65535 && p.Callback == "http://127.0.0.1:"+strconv.Itoa(port)+"/callback" && opaque.MatchString(p.Challenge) && opaque.MatchString(p.State)
}

type Grant struct{ Code, Session, CSRF string }

func (s Server) Authorize(ctx context.Context, p Pair, password, otp string) (Grant, error) {
	if p != (Pair{}) && !p.valid() {
		return Grant{}, ErrInvalid
	}
	var g Grant
	var denied bool
	err := s.write(ctx, func(_ *sql.Tx, o *owner) error {
		t := s.Now()
		now := t.Unix()
		if now < o.Retry {
			return ErrLimited
		}
		if !s.Account.verify(password, otp, t, o) {
			denied = true
			o.Failures++
			if o.Failures >= 5 {
				o.Retry = now + 60
				o.Failures = 0
			}
			return nil
		}
		if p != (Pair{}) && o.Refresh != "" && o.RefreshExpiry > now && !p.Replace {
			return ErrConflict
		}
		o.Failures = 0
		g = Grant{Token(), Token(), Token()}
		o.Session = Digest(g.Session)
		o.CSRF = Digest(g.CSRF)
		o.SessionExpiry = now + 1800
		if p == (Pair{}) {
			g.Code = ""
			return nil
		}
		o.Challenge = p.Challenge
		o.Callback = p.Callback
		o.Code = Digest(g.Code)
		o.CodeExpiry = now + 90
		o.Replace = p.Replace
		return nil
	})
	if denied && err == nil {
		err = ErrDenied
	}
	if err != nil {
		return Grant{}, err
	}
	return g, nil
}

type Credentials struct {
	Access, Refresh string
	Epoch, Expires  int64
}
type Exchange struct{ Code, Verifier, Callback, Refresh string }

func (s Server) Exchange(ctx context.Context, r Exchange) (Credentials, error) {
	var c Credentials
	err := s.write(ctx, func(_ *sql.Tx, o *owner) error {
		now := s.Now().Unix()
		if r.Refresh != "" {
			if r.Code != "" || !match(o.Refresh, r.Refresh) || o.RefreshExpiry <= now {
				return ErrDenied
			}
		} else {
			if !match(o.Code, r.Code) || !opaque.MatchString(r.Verifier) || !match(o.Challenge, r.Verifier) || o.Callback != r.Callback || o.CodeExpiry <= now {
				return ErrDenied
			}
			if o.Refresh != "" && o.RefreshExpiry > now && !o.Replace {
				return ErrConflict
			}
			o.Code = ""
			o.Epoch++
			o.Trusted = nil
		}
		c = Credentials{Token(), Token(), o.Epoch, now + 600}
		o.Access = Digest(c.Access)
		o.Refresh = Digest(c.Refresh)
		o.AccessExpiry = c.Expires
		o.RefreshExpiry = now + 30*86400
		return nil
	})
	if err != nil {
		return Credentials{}, err
	}
	return c, nil
}
func (s Server) Session(ctx context.Context, session, csrf, action string) error {
	return s.write(ctx, func(_ *sql.Tx, o *owner) error {
		if !match(o.Session, session) || o.SessionExpiry <= s.Now().Unix() || !match(o.CSRF, csrf) {
			return ErrDenied
		}
		switch action {
		case "logout":
			o.Session = ""
			o.CSRF = ""
		case "revoke":
			o.Access = ""
			o.Refresh = ""
			o.Code = ""
			o.Trusted = nil
			o.Epoch++
		default:
			return ErrInvalid
		}
		return nil
	})
}
func (s Server) authorized(ctx context.Context, c Credentials, fn change) error {
	return s.write(ctx, func(tx *sql.Tx, o *owner) error {
		if o.Epoch != c.Epoch || !match(o.Access, c.Access) || o.AccessExpiry <= s.Now().Unix() {
			return ErrDenied
		}
		return fn(tx, o)
	})
}
