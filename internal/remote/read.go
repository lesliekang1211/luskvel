package remote

import (
	"database/sql"
	"errors"
	"net/http"
)

type ReadRequest struct {
	IDs   []string
	Trust string
	Seq   int64
}
type Sealed struct {
	Rev    int64
	Cipher string
}
type ReadResult struct {
	Seq   int64
	Items map[string]Sealed
}

func (s Server) browser(r *http.Request, fn change) error {
	return s.write(r.Context(), func(tx *sql.Tx, o *owner) error {
		if !match(o.Session, cookie(r, "session")) || !match(o.CSRF, r.Header.Get("X-CSRF-Token")) || r.Header.Get("Origin") != s.Origin || o.SessionExpiry <= s.Now().Unix() {
			return ErrDenied
		}
		return fn(tx, o)
	})
}
func (s Server) readPrivate(r *http.Request, q ReadRequest) (ReadResult, error) {
	result := ReadResult{Items: map[string]Sealed{}}
	if len(q.IDs) == 0 || len(q.IDs) > 64 {
		return result, ErrInvalid
	}
	err := s.browser(r, func(tx *sql.Tx, o *owner) error {
		if q.Trust != "" && o.Trusted[Digest(q.Trust)] <= s.Now().Unix() {
			return ErrDenied
		}
		if q.Seq != 0 && q.Seq != o.Seq {
			return ErrConflict
		}
		result.Seq = o.Seq
		total := 0
		for _, id := range q.IDs {
			if !opaque.MatchString(id) {
				return ErrInvalid
			}
			var item Sealed
			e := tx.QueryRowContext(r.Context(), "SELECT rev,payload FROM p7_objects WHERE id=$1 AND payload<>''", id).Scan(&item.Rev, &item.Cipher)
			if errors.Is(e, sql.ErrNoRows) {
				continue
			}
			if e != nil {
				return e
			}
			total += len(item.Cipher)
			if total > 3<<20 {
				return ErrInvalid
			}
			result.Items[id] = item
		}
		return nil
	})
	return result, err
}
func (s Server) trustBrowser(r *http.Request, op, previous string) (string, error) {
	var token string
	err := s.browser(r, func(_ *sql.Tx, o *owner) error {
		if op == "forget-all" {
			o.Trusted = nil
			return nil
		}
		if op == "forget" {
			if !opaque.MatchString(previous) {
				return ErrInvalid
			}
			delete(o.Trusted, Digest(previous))
			return nil
		}
		if op != "trust" {
			return ErrInvalid
		}
		if o.Trusted == nil {
			o.Trusted = map[string]int64{}
		}
		now := s.Now().Unix()
		for id, t := range o.Trusted {
			if t <= now {
				delete(o.Trusted, id)
			}
		}
		if previous != "" {
			delete(o.Trusted, Digest(previous))
		}
		if len(o.Trusted) >= 20 {
			return ErrLimited
		}
		token = Token()
		o.Trusted[Digest(token)] = now + 30*86400
		return nil
	})
	return token, err
}
