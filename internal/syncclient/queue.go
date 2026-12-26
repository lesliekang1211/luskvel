package syncclient

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/workspace"
	"maps"
	"slices"
)

// The journal lives outside the backed-up workspace. Store only local
// fingerprints and ciphertext. Rebuild the authorized view before each send.
type Queue struct {
	DB     *sql.DB
	Device remote.Credentials
	Key    envelope.Key
}
type Object struct {
	Version int64
	Hash    string
}
type Pending struct {
	Batch     remote.Batch
	After     map[string]Object
	Attempted bool
}
type journal struct {
	Epoch, Seq int64
	Base       map[string]Object
	Next       *Pending
}
type Plan struct {
	Upload, Erase, Blocked int
	Waiting                bool
}
type Transport interface {
	Post(context.Context, string, remote.Credentials, any, any) error
}

var ErrCompare = errors.New("restore comparison required")
var ErrSecrets = errors.New("sensitive data excluded")
var ErrPreview = errors.New("refresh preview before sending")
var ErrOversize = errors.New("本次同步超出 3 MiB 或 5,000 项限制，未发送。请核对授权范围")

func checkBatch(batch remote.Batch) error {
	if len(batch.Changes) > remote.MaxMutations {
		return ErrOversize
	}
	raw, e := json.Marshal(batch)
	if e != nil {
		return e
	}
	if len(raw) > remote.MaxCommitBytes {
		return ErrOversize
	}
	return nil
}

func (q Queue) load(ctx context.Context) (journal, error) {
	var j journal
	if q.Device.Epoch <= 0 {
		return j, remote.ErrDenied
	}
	if _, e := q.DB.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS outbox (slot INTEGER PRIMARY KEY, body TEXT NOT NULL)"); e != nil {
		return j, e
	}
	var raw string
	e := q.DB.QueryRowContext(ctx, "SELECT body FROM outbox WHERE slot=1").Scan(&raw)
	if errors.Is(e, sql.ErrNoRows) {
		return journal{Epoch: q.Device.Epoch, Base: map[string]Object{}}, nil
	}
	if e != nil {
		return j, e
	}
	if json.Unmarshal([]byte(raw), &j) != nil || j.Epoch != q.Device.Epoch || j.Base == nil {
		return j, ErrCompare
	}
	return j, nil
}
func (q Queue) store(ctx context.Context, j journal) error {
	raw, e := json.Marshal(j)
	if e != nil {
		return e
	}
	_, e = q.DB.ExecContext(ctx, "INSERT OR REPLACE INTO outbox VALUES(1,?)", string(raw))
	return e
}
func Label(id string, rev int64) string { return fmt.Sprintf("object/%s/%d", id, rev) }
func Project(p workspace.Projection) (map[string][]byte, error) {
	objects := map[string][]byte{}
	for id, n := range p.Notes {
		raw, e := json.Marshal(n)
		if e != nil {
			return nil, e
		}
		objects[remote.Digest("note/"+id)] = raw
	}
	return objects, nil
}
func (q Queue) plan(j journal, objects map[string][]byte) (Plan, *Pending, error) {
	var report Plan
	p := Pending{Batch: remote.Batch{Op: remote.Token(), Epoch: j.Epoch, Base: j.Seq}, After: maps.Clone(j.Base)}
	if q.Key == (envelope.Key{}) {
		return report, nil, remote.ErrDenied
	}
	ids := map[string]bool{}
	for id := range j.Base {
		ids[id] = true
	}
	for id := range objects {
		ids[id] = true
	}
	for _, id := range slices.Sorted(maps.Keys(ids)) {
		old := j.Base[id]
		data, ok := objects[id]
		fingerprint := ""
		if ok {
			fingerprint = remote.Digest(string(q.Key[:]) + string(data))
		}
		if fingerprint == old.Hash {
			continue
		}
		m := remote.Mutation{ID: id, Base: old.Version, Delete: !ok}
		if ok {
			b, e := q.Key.Encrypt(Label(id, old.Version+1), data)
			if id == remote.Digest("vault/v1") {
				var wrapper envelope.Packet
				if json.Unmarshal(data, &wrapper) != nil || wrapper.Purpose != envelope.Vault || len(wrapper.Salt) != 16 || len(wrapper.Recovery) != 60 || len(wrapper.Password) != 60 || len(wrapper.Data) != 60 {
					return report, nil, remote.ErrInvalid
				}
				b, e = json.Marshal(wrapper)
			}
			if e != nil {
				return report, nil, e
			}
			m.Cipher = b
			report.Upload++
		} else {
			report.Erase++
		}
		p.After[id] = Object{old.Version + 1, fingerprint}
		p.Batch.Changes = append(p.Batch.Changes, m)
	}
	if len(p.Batch.Changes) == 0 {
		return report, nil, nil
	}
	if j.Next != nil && maps.Equal(p.After, j.Next.After) {
		p = *j.Next
	}
	return report, &p, nil
}
func (q Queue) Stage(ctx context.Context, objects map[string][]byte) (Plan, error) {
	j, e := q.load(ctx)
	if e != nil {
		return Plan{}, e
	}
	plan, next, e := q.plan(j, objects)
	if e != nil {
		return plan, e
	}
	if j.Next != nil && j.Next.Attempted {
		plan.Waiting = true
		return plan, nil
	}
	if next != nil {
		if e = checkBatch(next.Batch); e != nil {
			return plan, e
		}
	}
	j.Next = next
	return plan, q.store(ctx, j)
}
func (q Queue) Send(ctx context.Context, t Transport, current map[string][]byte) error {
	j, e := q.load(ctx)
	if e != nil {
		return e
	}
	if j.Next == nil {
		return nil
	}
	n := j.Next
	_, next, e := q.plan(j, current)
	if e != nil {
		return e
	}
	changed := next == nil || !maps.Equal(next.After, n.After)
	var r remote.Receipt
	if n.Attempted {
		query := struct {
			Op     string
			Cancel bool
		}{n.Batch.Op, changed}
		if e = t.Post(ctx, "/api/v1/receipt", q.Device, query, &r); e != nil {
			return e
		}
		if r.Seq < 0 {
			j.Next = nil
			if e = q.store(ctx, j); e != nil {
				return e
			}
			return ErrPreview
		}
	}
	if r.Seq == 0 {
		if changed {
			return ErrPreview
		}
		if e = checkBatch(n.Batch); e != nil {
			return e
		}
		n.Attempted = true
		if e = q.store(ctx, j); e != nil {
			return e
		}
		if e = t.Post(ctx, "/api/v1/commit", q.Device, n.Batch, &r); e != nil {
			return e
		}
	}
	if r.Digest != n.Batch.Fingerprint() || r.Seq != j.Seq+1 {
		return remote.ErrConflict
	}
	j.Base = n.After
	j.Seq = r.Seq
	j.Next = nil
	if e = q.store(ctx, j); e != nil {
		return e
	}
	if changed {
		return ErrPreview
	}
	return nil
}

// Compare uses known common versions, never wall clocks or absence alone.
func Compare(common, local, cloud string) string {
	switch {
	case local == cloud:
		return "equal"
	case common == "" || local == "" || cloud == "":
		return "review"
	case local == common:
		return "download"
	case cloud == common:
		return "upload"
	default:
		return "conflict"
	}
}

// Missing from a restored workspace is not evidence of deletion. Only allow
// cleanup for entities still present locally and explicitly excluded by policy.
func (q Queue) CheckKnown(ctx context.Context, known map[string]bool) error {
	j, e := q.load(ctx)
	if e != nil {
		return e
	}
	sets := []map[string]Object{j.Base}
	if j.Next != nil {
		sets = append(sets, j.Next.After)
	}
	for _, set := range sets {
		for id, obj := range set {
			if obj.Hash != "" && !known[id] {
				return ErrCompare
			}
		}
	}
	return nil
}
