package main

import (
	"context"
	"database/sql"
	"encoding/base64"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/syncclient"
	"luskvel/internal/workspace"
	"maps"
	_ "modernc.org/sqlite"
)

type capture struct {
	Seq   int64
	Items map[string]remote.Sealed
}

func (c *capture) Post(ctx context.Context, path string, device remote.Credentials, in, out any) error {
	b := in.(remote.Batch)
	c.Seq++
	for _, m := range b.Changes {
		if m.Delete {
			delete(c.Items, m.ID)
		} else {
			c.Items[m.ID] = remote.Sealed{Rev: m.Base + 1, Cipher: base64.RawURLEncoding.EncodeToString(m.Cipher)}
		}
	}
	*out.(*remote.Receipt) = remote.Receipt{Seq: c.Seq, Digest: b.Fingerprint()}
	return nil
}
func frames() map[string]any {
	ctx := context.Background()
	db, e := sql.Open("sqlite", ":memory:")
	if e != nil {
		panic(e)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	p, k, recovery, e := envelope.NewVault("合成主密码")
	if e != nil {
		panic(e)
	}
	q := syncclient.Queue{DB: db, Device: remote.Credentials{Epoch: 1}, Key: k}
	wire := &capture{Items: map[string]remote.Sealed{}}
	notes := map[string]workspace.PrivateNote{}
	add := func(id, word string) {
		notes[id] = workspace.PrivateNote{Document: workspace.Document{Entry: workspace.Entry{ID: id, Title: "合成"}, Blocks: []workspace.Block{{ID: "b-" + id, Text: word}}}}
	}
	step := func() capture {
		data, e := syncclient.Indexed(workspace.Projection{Notes: notes}, p)
		if e != nil {
			panic(e)
		}
		if _, e = q.Stage(ctx, data); e != nil {
			panic(e)
		}
		if e = q.Send(ctx, wire, data); e != nil {
			panic(e)
		}
		return capture{wire.Seq, maps.Clone(wire.Items)}
	}
	add("A", "干涉条纹")
	add("B", "紫外光谱")
	add("C", "温度变化")
	f := []capture{step()}
	add("A", "干涉修正")
	f = append(f, step())
	delete(notes, "B")
	f = append(f, step())
	delete(notes, "C")
	f = append(f, step())
	p, k, _, e = envelope.NewVault("合成新密码")
	if e != nil {
		panic(e)
	}
	q.Key = k
	f = append(f, step())
	return map[string]any{"frames": f, "recovery": recovery, "docs": []string{remote.Digest("note/A"), remote.Digest("note/B"), remote.Digest("note/C")}}
}
