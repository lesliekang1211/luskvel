package workspace

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"math"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Dataset revisions are stored atomically in the workspace snapshot. History
// contains only previous versions and shares the owner's local backup policy.
type Dataset struct {
	ID, Owner, Name string
	Rev, High       int64
	Fields          []Field
	Rows            []Record
	Views           []View
}
type Field struct{ ID, Name, Kind, Config string }
type Record struct {
	ID, Title, Detail     string
	Seq, Created, Updated int64
	Values                map[string]string
}
type View struct {
	ID, Name, Kind, Filter, Sort, Group, Query string
	Desc                                       bool
	Hidden                                     []string
}
type DatasetInfo struct {
	ID, Name, Owner string
	Rev             int64
}
type DatasetResult struct {
	Data    *Dataset
	List    []DatasetInfo
	History []int64
}

func validValue(f Field, v string) bool {
	if v == "" {
		return true
	}
	switch f.Kind {
	case "text", "tags":
		return true
	case "number":
		n, e := strconv.ParseFloat(v, 64)
		return e == nil && !math.IsNaN(n) && !math.IsInf(n, 0)
	case "date", "time":
		layout := "2006-01-02"
		if f.Kind == "time" {
			layout = "15:04"
		}
		_, e := time.Parse(layout, v)
		return e == nil
	case "bool":
		return v == "true" || v == "false"
	case "url":
		u, e := url.Parse(v)
		return e == nil && u.Host != "" && (u.Scheme == "https" || u.Scheme == "http")
	case "select", "multi", "status":
		vals := []string{v}
		if f.Kind == "multi" {
			vals = strings.Split(v, ",")
		}
		for _, x := range vals {
			if !slices.Contains(strings.Split(f.Config, ","), x) {
				return false
			}
		}
		return true
	case "file", "image":
		return len(v) == 64
	case "link":
		k, id, _ := strings.Cut(v, ":")
		return (k == "doc" || k == "block" || k == "row") && uuid.Validate(id) == nil
	}
	return false
}
func (d *Dataset) prepare(ctx context.Context, tx *sql.Tx, old Dataset, restore bool) error {
	if strings.TrimSpace(d.Name) == "" || len(d.Fields) > 64 || len(d.Views) > 50 || len(d.Rows) > 5000 || d.Fields == nil || d.Rows == nil || d.Views == nil {
		return ErrInvalid
	}
	var exists bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM documents WHERE id=?)", d.Owner).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrInvalid
	}
	fs := map[string]Field{}
	names := map[string]bool{}
	for _, f := range d.Fields {
		if uuid.Validate(f.ID) != nil || fs[f.ID].ID != "" || strings.TrimSpace(f.Name) == "" || names[f.Name] || !slices.Contains(strings.Fields("text number bool date time select multi tags status file image url link formula"), f.Kind) {
			return ErrInvalid
		}
		fs[f.ID] = f
		names[f.Name] = true
	}
	seen := map[string]bool{}
	for _, v := range d.Views {
		if uuid.Validate(v.ID) != nil || seen[v.ID] || strings.TrimSpace(v.Name) == "" || (v.Kind != "table" && v.Kind != "board") {
			return ErrInvalid
		}
		seen[v.ID] = true
		for _, key := range append(slices.Clone(v.Hidden), v.Filter, v.Sort, v.Group) {
			if key != "" && fs[key].ID == "" {
				return ErrInvalid
			}
		}
	}
	prev := map[string]Record{}
	for _, r := range old.Rows {
		prev[r.ID] = r
	}
	rows := map[string]bool{}
	for _, r := range d.Rows {
		if uuid.Validate(r.ID) != nil || rows[r.ID] || strings.TrimSpace(r.Title) == "" || r.Values == nil {
			return ErrInvalid
		}
		rows[r.ID] = true
	}
	now := time.Now().UnixMilli()
	d.High = old.High
	for i := range d.Rows {
		r := &d.Rows[i]
		p, ok := prev[r.ID]
		if !restore {
			if ok {
				r.Created = p.Created
				r.Seq = p.Seq
				r.Updated = p.Updated
				if r.Title != p.Title || r.Detail != p.Detail || !maps.Equal(r.Values, p.Values) {
					r.Updated = now
				}
			} else {
				d.High++
				r.Seq = d.High
				r.Created = now
				r.Updated = now
			}
		}
		for k, v := range r.Values {
			f, ok := fs[k]
			if !ok || !validValue(f, v) {
				return ErrInvalid
			}
			if v == "" || restore || p.Values[k] == v {
				continue
			}
			var query string
			target := v
			switch f.Kind {
			case "link":
				kind, id, _ := strings.Cut(v, ":")
				target = id
				switch kind {
				case "row":
					if !rows[id] {
						return ErrInvalid
					}
				case "doc":
					query = "SELECT EXISTS(SELECT 1 FROM documents WHERE id=?)"
				case "block":
					query = "SELECT EXISTS(SELECT 1 FROM blocks WHERE id=?)"
				}
			case "file", "image":
				query = "SELECT EXISTS(SELECT 1 FROM attachments WHERE hash=?)"
			}
			if query != "" {
				if err := tx.QueryRowContext(ctx, query, target).Scan(&exists); err != nil {
					return err
				}
				if !exists {
					return ErrInvalid
				}
			}
		}
	}
	return nil
}
func (s *Store) Dataset(ctx context.Context, op string, d Dataset, version int64) (DatasetResult, error) {
	out := DatasetResult{List: []DatasetInfo{}, History: []int64{}}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	if op == "list" {
		rows, e := tx.QueryContext(ctx, "SELECT json_extract(value,'$.ID'),json_extract(value,'$.Name'),json_extract(value,'$.Owner'),json_extract(value,'$.Rev') FROM preferences WHERE key GLOB 'dataset/*' ORDER BY 2,1")
		if e != nil {
			return out, e
		}
		defer rows.Close()
		for rows.Next() {
			var info DatasetInfo
			if e = rows.Scan(&info.ID, &info.Name, &info.Owner, &info.Rev); e != nil {
				return out, e
			}
			out.List = append(out.List, info)
		}
		return out, rows.Err()
	}
	if uuid.Validate(d.ID) != nil {
		return out, ErrInvalid
	}
	key := "dataset/" + d.ID
	prefix := "dataset-history/" + d.ID + "/"
	var raw string
	var old Dataset
	err = tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key=?", key).Scan(&raw)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) || op != "save" || d.Rev != 0 {
			return out, err
		}
	} else if err = json.Unmarshal([]byte(raw), &old); err != nil {
		return out, err
	}
	switch op {
	case "get":
		d = old
	case "save", "restore":
		if d.Rev != old.Rev || (old.ID != "" && d.Owner != old.Owner) {
			return out, ErrConflict
		}
		if op == "restore" {
			var body string
			if err = tx.QueryRowContext(ctx, "SELECT value FROM preferences WHERE key=?", prefix+strconv.FormatInt(version, 10)).Scan(&body); err != nil {
				return out, err
			}
			if err = json.Unmarshal([]byte(body), &d); err != nil {
				return out, err
			}
		}
		if err = d.prepare(ctx, tx, old, op == "restore"); err != nil {
			return out, err
		}
		d.Rev = old.Rev + 1
		b, e := json.Marshal(d)
		if e != nil {
			return out, e
		}
		if len(b) > 2<<20 {
			return out, ErrInvalid
		}
		if old.ID != "" {
			if _, err = tx.ExecContext(ctx, "INSERT INTO preferences VALUES(?,?)", prefix+strconv.FormatInt(old.Rev, 10), raw); err != nil {
				return out, err
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM preferences WHERE key=?", prefix+strconv.FormatInt(old.Rev-50, 10)); err != nil {
				return out, err
			}
		}
		if _, err = tx.ExecContext(ctx, "INSERT OR REPLACE INTO preferences VALUES(?,?)", key, string(b)); err != nil {
			return out, err
		}
	default:
		return out, ErrInvalid
	}
	out.Data = &d
	for i := d.Rev - 1; i > 0 && len(out.History) < 50; i-- {
		out.History = append(out.History, i)
	}
	return out, tx.Commit()
}
