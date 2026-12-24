package workspace

import (
	"context"
	"database/sql"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"unicode/utf16"
	"unicode/utf8"
)

type Search struct {
	Term, Doc, Type       string
	Regex, Exact, Rebuild bool
	Since, Until          int64
	Targets               []string
}
type Hit struct {
	Doc, Block, Kind, Before, Match, After string
	Start, End                             int
	Rev                                    int64
}
type Results struct {
	Hits []Hit
	More bool
}
type searchCache struct {
	mu sync.Mutex
	db *sql.DB
}

func (i *searchCache) close() {
	if i.db != nil {
		i.db.Close()
		i.db = nil
	}
}
func short(s string) string {
	var out strings.Builder
	prev := ""
	for _, r := range s {
		k := strconv.FormatInt(int64(r), 16)
		out.WriteString(" u" + k)
		if prev != "" {
			out.WriteString(" b" + prev + "x" + k)
		}
		prev = k
	}
	return out.String()
}

// A private connection indexes a read snapshot without locking the editor writer.
// The cache is derived and disposable. Only documents with a new revision are read.
func (s *Store) refreshIndex(ctx context.Context, reset bool) error {
	i := &s.index
	if reset {
		i.close()
	}
	if i.db == nil {
		db, e := sql.Open("sqlite", ":memory:")
		if e != nil {
			return e
		}
		i.db = db
		db.SetMaxOpenConns(1)
		if _, e = db.ExecContext(ctx, "ATTACH DATABASE ? AS src", dsn(filepath.Join(s.root, "workspace.db"))+"?mode=ro"); e != nil {
			return e
		}
		if _, e = db.ExecContext(ctx, `CREATE TABLE tracked(doc PRIMARY KEY,rev);
 CREATE TABLE items(doc TEXT,block TEXT,kind TEXT,body TEXT);
 CREATE INDEX by_doc ON items(doc);
 CREATE VIRTUAL TABLE long_idx USING fts5(body, tokenize='trigram case_sensitive 1',detail=none);
 CREATE VIRTUAL TABLE short_idx USING fts5(body, tokenize='ascii',detail=none);
 CREATE TABLE dirty(doc PRIMARY KEY);`); e != nil {
			return e
		}
	}
	tx, e := i.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	_, e = tx.ExecContext(ctx, `DELETE FROM dirty;
 INSERT INTO dirty SELECT id FROM src.documents d LEFT JOIN tracked t ON d.id=t.doc WHERE t.rev IS NULL OR d.rev<>t.rev;
 INSERT OR IGNORE INTO dirty SELECT doc FROM tracked WHERE doc NOT IN (SELECT id FROM src.documents);
 DELETE FROM long_idx WHERE rowid IN (SELECT rowid FROM items WHERE doc IN dirty);
 DELETE FROM short_idx WHERE rowid IN (SELECT rowid FROM items WHERE doc IN dirty);
 DELETE FROM items WHERE doc IN dirty;
 DELETE FROM tracked WHERE doc IN dirty;
 INSERT INTO tracked SELECT id,rev FROM src.documents WHERE id IN dirty;
 INSERT INTO items SELECT id,'','title',title FROM src.documents WHERE id IN dirty;
 INSERT INTO items SELECT doc_id,id,kind,coalesce(json_extract(content_json,'$.text'),json_extract(content_json,'$.rawLatex'),'') FROM src.blocks WHERE doc_id IN dirty ORDER BY doc_id,sort_key;
 INSERT INTO items SELECT b.doc_id,b.id,'file',a.name FROM src.attachments a JOIN src.blocks b ON b.id=a.block WHERE b.doc_id IN dirty`)
	if e != nil {
		return e
	}
	rows, e := tx.QueryContext(ctx, "SELECT rowid,body FROM items WHERE doc IN dirty")
	if e != nil {
		return e
	}
	defer rows.Close()
	a, e := tx.PrepareContext(ctx, "INSERT INTO long_idx(rowid,body) VALUES(?,?)")
	if e != nil {
		return e
	}
	defer a.Close()
	b, e := tx.PrepareContext(ctx, "INSERT INTO short_idx(rowid,body) VALUES(?,?)")
	if e != nil {
		return e
	}
	defer b.Close()
	for rows.Next() {
		var id int64
		var body string
		if e = rows.Scan(&id, &body); e != nil {
			return e
		}
		lower := strings.ToLower(body)
		if _, e = a.ExecContext(ctx, id, lower); e != nil {
			return e
		}
		if _, e = b.ExecContext(ctx, id, short(lower)); e != nil {
			return e
		}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	return tx.Commit()
}
func units(s string) int { return len(utf16.Encode([]rune(s))) }
func (s *Store) Search(ctx context.Context, q Search) (Results, error) {
	out := Results{Hits: []Hit{}}
	if len(q.Term) > 1024 || q.Term == "" && !q.Rebuild {
		return out, ErrInvalid
	}
	pattern := q.Term
	if !q.Regex {
		pattern = regexp.QuoteMeta(pattern)
	}
	if !q.Exact {
		pattern = "(?i)" + pattern
	}
	re, e := regexp.Compile(pattern)
	if e != nil {
		return out, ErrInvalid
	}
	i := &s.index
	i.mu.Lock()
	defer i.mu.Unlock()
	if ctx.Err() != nil {
		return out, ctx.Err()
	}
	if e = s.refreshIndex(ctx, q.Rebuild); e != nil {
		i.close()
		return out, e
	}
	if q.Term == "" {
		return out, nil
	}
	query := "SELECT i.doc,i.block,i.kind,i.body,t.rev FROM items i JOIN tracked t ON t.doc=i.doc WHERE 1=1"
	var args []any
	if !q.Regex && !strings.ContainsRune(q.Term, 0) {
		chars := []rune(strings.ToLower(q.Term))
		if len(chars) < 3 {
			terms := strings.Fields(short(string(chars)))
			query += " AND i.rowid IN (SELECT rowid FROM short_idx WHERE short_idx MATCH ?)"
			args = append(args, terms[len(terms)-1])
		} else {
			query += " AND i.rowid IN (SELECT rowid FROM long_idx WHERE long_idx MATCH ?)"
			args = append(args, "\""+strings.ReplaceAll(string(chars[:3]), "\"", "\"\"")+"\"")
		}
	}
	if q.Doc != "" {
		query += " AND i.doc=?"
		args = append(args, q.Doc)
	}
	if q.Type != "" {
		query += " AND i.kind=?"
		args = append(args, q.Type)
	}
	targets := map[string]bool{}
	for _, id := range q.Targets {
		targets[id] = true
	}
	rows, e := i.db.QueryContext(ctx, query+" ORDER BY i.doc,i.rowid", args...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var h Hit
		var body string
		if e = rows.Scan(&h.Doc, &h.Block, &h.Kind, &body, &h.Rev); e != nil {
			return out, e
		}
		if q.Targets != nil && !targets[h.Doc] && !targets[h.Block] {
			continue
		}
		ms, _ := strconv.ParseInt(strings.ReplaceAll(h.Doc, "-", "")[:12], 16, 64)
		if ms < q.Since || q.Until > 0 && ms >= q.Until {
			continue
		}
		offset, prev := 0, 0
		for _, loc := range re.FindAllStringIndex(body, 1002) {
			if ctx.Err() != nil {
				return out, ctx.Err()
			}
			start, end := loc[0], loc[1]
			if start == end {
				continue
			}
			if len(out.Hits) >= 500 {
				out.More = true
				return out, nil
			}
			offset += units(body[prev:start])
			h.Start = offset
			h.End = offset + units(body[start:end])
			prev = end
			offset = h.End
			l, r := start, end
			for j := 0; j < 22 && l > 0; j++ {
				_, n := utf8.DecodeLastRuneInString(body[:l])
				l -= n
			}
			for j := 0; j < 36 && r < len(body); j++ {
				_, n := utf8.DecodeRuneInString(body[r:])
				r += n
			}
			h.Before = body[l:start]
			h.Match = body[start:end]
			h.After = body[end:r]
			if len(h.Match) > 512 {
				h.Match = string([]rune(h.Match)[:min(100, utf8.RuneCountInString(h.Match))]) + "…"
			}
			out.Hits = append(out.Hits, h)
		}
	}
	return out, rows.Err()
}
