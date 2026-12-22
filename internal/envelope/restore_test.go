package envelope

import (
	"encoding/base64"
	"encoding/json"
	"luskvel/internal/storage"
	"os"
	"os/exec"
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
	// Transfer only the sealed file into an unrelated working directory.
	target := t.TempDir()
	check(os.WriteFile(filepath.Join(target, "portable.json"), bundle, 0600))
	exe, e := os.Executable()
	check(e)
	cmd := exec.Command(exe, "-test.run=^TestPortableReader$")
	cmd.Dir = target
	cmd.Env = append(os.Environ(), "P0_SYNTHETIC="+base64.StdEncoding.EncodeToString(key))
	if out, e := cmd.CombinedOutput(); e != nil {
		t.Fatalf("%v %s", e, out)
	}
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
func TestPortableReader(t *testing.T) {
	secret := os.Getenv("P0_SYNTHETIC")
	if secret == "" {
		t.Skip("subprocess only")
	}
	key, e := base64.StdEncoding.DecodeString(secret)
	if e != nil {
		t.Fatal(e)
	}
	bytes, e := os.ReadFile("portable.json")
	if e != nil {
		t.Fatal(e)
	}
	var packet Packet
	if e = json.Unmarshal(bytes, &packet); e != nil {
		t.Fatal(e)
	}
	raw, e := packet.Restore("", key)
	if e != nil {
		t.Fatal(e)
	}
	if e = os.WriteFile("new.db", raw, 0600); e != nil {
		t.Fatal(e)
	}
	db, e := storage.Open(t.Context(), "new.db")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	n, e := storage.Load(t.Context(), db)
	if e != nil || n.Rev != 2 || n.Blocks[0] != "研究光的传播。甲甲" {
		t.Fatal("restore mismatch")
	}
}
