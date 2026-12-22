package storage

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBaseline(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	check := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	db, e := Open(ctx, filepath.Join(dir, "库.db"))
	check(e)
	defer db.Close()
	var version, mode string
	check(db.QueryRow("select sqlite_version()").Scan(&version))
	check(db.QueryRow("pragma journal_mode").Scan(&mode))
	if mode != "wal" {
		t.Fatal(mode)
	}
	if _, e = db.Exec("insert into blocks values(4,2,'')"); e == nil {
		t.Fatal("FK")
	}
	n, e := Load(ctx, db)
	check(e)
	check(Save(ctx, db, n))
	if Save(ctx, db, n) == nil {
		t.Fatal("stale")
	}
	start := time.Now()
	_, e = db.Exec(`DELETE FROM blocks;
 WITH RECURSIVE d(i) AS (VALUES(2) UNION ALL SELECT i+1 FROM d WHERE i<1000) INSERT INTO documents SELECT i,0 FROM d;
 WITH RECURSIVE b(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM b WHERE i<100000)
 INSERT INTO blocks SELECT i,1+(i-1)/100,CASE WHEN i%100=0 THEN '损失函数 loss' ELSE '控制样本 sample' END||i FROM b;
 INSERT INTO search(rowid,body) SELECT id,body FROM blocks;`)
	check(e)
	t.Log(version, mode, "seed+index", time.Since(start))
	for _, term := range []string{"损", "损失", "损失函", "loss"} {
		q := "select count(*) from search where search match ?"
		if len([]rune(term)) < 3 {
			q = "select count(*) from blocks where instr(body,?)>0"
		}
		start = time.Now()
		var count int
		check(db.QueryRow(q, term).Scan(&count))
		if count != 1000 {
			t.Fatal(count)
		}
		t.Log(term, count, time.Since(start))
	}
	dst := filepath.Join(dir, "copy.db")
	start = time.Now()
	_, e = db.Exec("VACUUM INTO ?", dst)
	check(e)
	info, e := os.Stat(dst)
	check(e)
	t.Log("snapshot", info.Size(), time.Since(start))
	copyDB, e := sql.Open("sqlite", dst)
	check(e)
	defer copyDB.Close()
	var total int
	var status string
	check(copyDB.QueryRow("pragma integrity_check").Scan(&status))
	check(copyDB.QueryRow("select count(*) from blocks").Scan(&total))
	if status != "ok" || total != 100000 {
		t.Fatal(status, total)
	}
}
