package workspace

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
)

// PrivateNote excludes history, file paths, resource hashes and runtime metadata.
type PrivateNote struct {
	Document
	Collections []Dataset
	Tags        []LibraryItem
	Links       []PrivateLink
}
type PrivateLink struct{ Block, Kind, Target string }
type Projection struct {
	Notes      map[string]PrivateNote
	Blocked    []string
	RuleSource map[string]string `json:"-"`
}

var sensitive = regexp.MustCompile(`(?i)(-----BEGIN [A-Z ]*PRIVATE KEY|(?:token|password|secret|api[_-]?key)\s*["']?\s*[:=]|bearer\s+[a-z0-9._-]{10}|[a-z]:\\\\|file://|luskvel://|(?:sk-|ghp_)[a-z0-9_-]{16})`)

// Project evaluates one consistent snapshot. Missing rules inherit the closest
// ancestor. An unconfigured root never grants permission.
func (s *Store) Project(ctx context.Context, rules map[string]bool) (Projection, error) {
	out := Projection{RuleSource: map[string]string{}, Notes: map[string]PrivateNote{}}
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	rows, e := tx.QueryContext(ctx, "SELECT id,coalesce(parent_id,'') FROM documents")
	if e != nil {
		return out, e
	}
	parents := map[string]string{}
	for rows.Next() {
		var id, p string
		if e = rows.Scan(&id, &p); e != nil {
			rows.Close()
			return out, e
		}
		parents[id] = p
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	allowed := map[string]bool{}
	for id := range parents {
		for cur, n := id, 0; cur != ""; cur, n = parents[cur], n+1 {
			if n > len(parents) {
				return out, ErrInvalid
			}
			if yes, ok := rules[cur]; ok {
				allowed[id] = yes
				out.RuleSource[id] = cur
				break
			}
		}
	}
	blocks := map[string]string{}
	for id, yes := range allowed {
		if !yes {
			continue
		}
		doc, e := read(ctx, tx, id)
		if e != nil {
			return out, e
		}
		if !allowed[doc.Parent] {
			doc.Parent = ""
		}
		for _, b := range doc.Blocks {
			blocks[b.ID] = id
		}
		out.Notes[id] = PrivateNote{Document: doc}
	}
	rows, e = tx.QueryContext(ctx, "SELECT key,value FROM preferences WHERE key GLOB 'dataset/*' OR key GLOB 'lib/*' ORDER BY key")
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var key, raw string
		if e = rows.Scan(&key, &raw); e != nil {
			rows.Close()
			return out, e
		}
		if strings.HasPrefix(key, "lib/") {
			var tag LibraryItem
			if json.Unmarshal([]byte(raw), &tag) != nil {
				return out, ErrInvalid
			}
			if tag.Kind != "tag" {
				continue
			}
			if tag.Block != "" {
				tag.Doc = blocks[tag.Block]
			}
			if d, ok := out.Notes[tag.Doc]; ok {
				d.Tags = append(d.Tags, tag)
				out.Notes[tag.Doc] = d
			}
			continue
		}
		var set Dataset
		if json.Unmarshal([]byte(raw), &set) != nil {
			return out, ErrInvalid
		}
		d, ok := out.Notes[set.Owner]
		if !ok {
			continue
		}
		for _, r := range set.Rows {
			for _, f := range set.Fields {
				switch f.Kind {
				case "link":
					kind, id, _ := strings.Cut(r.Values[f.ID], ":")
					if kind == "doc" && !allowed[id] || kind == "block" && blocks[id] == "" {
						delete(r.Values, f.ID)
					}
				case "file", "image":
					delete(r.Values, f.ID)
				}
			}
		}
		// View queries can refer to private targets.
		for i := range set.Views {
			set.Views[i].Query = ""
		}
		d.Collections = append(d.Collections, set)
		out.Notes[set.Owner] = d
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT src,kind,target FROM edges ORDER BY slot")
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var l PrivateLink
		if e = rows.Scan(&l.Block, &l.Kind, &l.Target); e != nil {
			rows.Close()
			return out, e
		}
		id := blocks[l.Block]
		if id == "" {
			continue
		}
		if blocks[l.Target] == "" && !allowed[l.Target] {
			l.Target = ""
		}
		d := out.Notes[id]
		d.Links = append(d.Links, l)
		out.Notes[id] = d
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	for id, n := range out.Notes {
		raw, e := json.Marshal(n)
		if e != nil {
			return out, e
		}
		if sensitive.Match(raw) {
			out.Blocked = append(out.Blocked, id)
			delete(out.Notes, id)
		}
	}
	return out, nil
}
