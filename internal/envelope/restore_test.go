package envelope

import (
	"encoding/json"
	"luskvel/internal/storage"
	"os"
	"path/filepath"
	"testing"
)

func TestIndependentRestore(t *testing.T) {
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	ctx := t.Context()
	dir := t.TempDir()
	db, e := storage.Open(ctx, filepath.Join(dir, "live.db"))
	check(e)
	defer db.Close()
	var key []byte
	var bundle []byte
	var last string
	for i := 0; i < 2; i++ {
		n, e := storage.Load(ctx, db)
		check(e)
		n.Blocks[0] += "甲"
		check(storage.Save(ctx, db, n))
		snap := filepath.Join(t.TempDir(), "snapshot.db")
		_, e = db.Exec("vacuum into ?", snap)
		check(e)
		raw, e := os.ReadFile(snap)
		check(e)
		packet, k, e := Seal(Backup, "备份独立口令", raw)
		check(e)
		key = k
		bundle, e = json.Marshal(packet)
		check(e)
		last = filepath.Join(t.TempDir(), "point.json")
		check(os.WriteFile(last, bundle, 0600))
	}
	check(db.Close())
	bundle, e = os.ReadFile(last)
	check(e)
	var point Packet
	check(json.Unmarshal(bundle, &point))
	if _, e := point.Restore("wrong", nil); e == nil {
		t.Fatal("wrong password")
	}
	for _, k := range [][]byte{nil, key} {
		raw, e := point.Restore("备份独立口令", k)
		check(e)
		dst := filepath.Join(t.TempDir(), "restore.db")
		check(os.WriteFile(dst, raw, 0600))
		restored, e := storage.Open(ctx, dst)
		check(e)
		note, e := storage.Load(ctx, restored)
		check(e)
		check(restored.Close())
		if note.Rev != 2 || note.Blocks[0] != "研究光的传播。甲甲" {
			t.Fatal(note)
		}
	}
	point.Data = point.Data[:len(point.Data)-1]
	if _, e := point.Restore("", key); e == nil {
		t.Fatal("truncated")
	}
}
