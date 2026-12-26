package remote

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

const MaxCommitBytes = 3 << 20
const MaxMutations = 5000

type Mutation struct {
	ID     string
	Base   int64
	Cipher []byte
	Delete bool
}
type Batch struct {
	Op          string
	Epoch, Base int64
	Changes     []Mutation
}
type Receipt struct {
	Seq    int64
	Digest string
}

func (b Batch) Fingerprint() string { raw, _ := json.Marshal(b); return Digest(string(raw)) }
func readReceipt(ctx context.Context, tx *sql.Tx, epoch int64, id string) (Receipt, error) {
	var r Receipt
	err := tx.QueryRowContext(ctx, "SELECT digest,seq FROM p7_receipts WHERE id=$1", strconv.FormatInt(epoch, 10)+"/"+id).Scan(&r.Digest, &r.Seq)
	if errors.Is(err, sql.ErrNoRows) {
		return r, nil
	}
	return r, err
}
func (s Server) Status(ctx context.Context, c Credentials, id string, cancel bool) (Receipt, error) {
	var r Receipt
	err := s.authorized(ctx, c, func(tx *sql.Tx, o *owner) error {
		var e error
		if !opaque.MatchString(id) {
			return ErrInvalid
		}
		r, e = readReceipt(ctx, tx, c.Epoch, id)
		if e == nil && cancel && r.Seq == 0 {
			r.Seq = -1
			_, e = tx.ExecContext(ctx, "INSERT INTO p7_receipts VALUES($1,'',-1)", strconv.FormatInt(c.Epoch, 10)+"/"+id)
		}
		return e
	})
	return r, err
}
func (s Server) Commit(ctx context.Context, c Credentials, b Batch) (Receipt, error) {
	var r Receipt
	if !opaque.MatchString(b.Op) || b.Epoch != c.Epoch || len(b.Changes) == 0 || len(b.Changes) > MaxMutations {
		return r, ErrInvalid
	}
	digest := b.Fingerprint()
	err := s.authorized(ctx, c, func(tx *sql.Tx, o *owner) error {
		old, e := readReceipt(ctx, tx, c.Epoch, b.Op)
		if e != nil {
			return e
		}
		if old.Seq != 0 {
			if old.Digest != digest {
				return ErrConflict
			}
			r = old
			return nil
		}
		if b.Base != o.Seq {
			return ErrConflict
		}
		seen := map[string]bool{}
		for _, m := range b.Changes {
			if !opaque.MatchString(m.ID) || seen[m.ID] || m.Base < 0 || m.Delete && len(m.Cipher) != 0 || !m.Delete && len(m.Cipher) < 28 {
				return ErrInvalid
			}
			seen[m.ID] = true
			if m.ID == Digest("vault/v1") {
				o.Trusted = nil
			}
			var rev int64
			e = tx.QueryRowContext(ctx, "SELECT rev FROM p7_objects WHERE id=$1", m.ID).Scan(&rev)
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				return e
			}
			if rev != m.Base {
				return ErrConflict
			}
			payload := ""
			if !m.Delete {
				payload = enc.EncodeToString(m.Cipher)
			}
			_, e = tx.ExecContext(ctx, "INSERT INTO p7_objects VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,payload=excluded.payload", m.ID, rev+1, payload)
			if e != nil {
				return e
			}
		}
		o.Seq++
		r = Receipt{o.Seq, digest}
		_, e = tx.ExecContext(ctx, "INSERT INTO p7_receipts VALUES($1,$2,$3)", strconv.FormatInt(c.Epoch, 10)+"/"+b.Op, digest, o.Seq)
		return e
	})
	if err != nil {
		return Receipt{}, err
	}
	return r, nil
}
func device(r *http.Request) Credentials {
	auth := r.Header.Get("Authorization")
	epoch, _ := strconv.ParseInt(r.Header.Get("X-Epoch"), 10, 64)
	if !strings.HasPrefix(auth, "Bearer ") {
		return Credentials{}
	}
	return Credentials{Access: strings.TrimPrefix(auth, "Bearer "), Epoch: epoch}
}
