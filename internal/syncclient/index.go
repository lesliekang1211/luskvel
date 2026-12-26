package syncclient

import (
	"encoding/json"
	"luskvel/internal/envelope"
	"luskvel/internal/remote"
	"luskvel/internal/workspace"
)

type Hit struct{ Doc, Block, Text string }

// The manifest and its plaintext fingerprints are encrypted together. Only
// the wrapped key packet is passed through without another encryption layer.
func Indexed(p workspace.Projection, packet envelope.Packet) (map[string][]byte, error) {
	if len(p.Blocked) != 0 {
		return nil, ErrSecrets
	}
	objects, e := Project(p)
	if e != nil {
		return nil, e
	}
	if len(objects) == 0 {
		return objects, nil
	}
	manifest := map[string]string{}
	for id, n := range p.Notes {
		hits := []Hit{{id, "", n.Title}}
		for _, b := range n.Blocks {
			hits = append(hits, Hit{id, b.ID, b.Text})
		}
		for _, tag := range n.Tags {
			hits = append(hits, Hit{id, tag.Block, tag.Label})
		}
		for _, set := range n.Collections {
			for _, r := range set.Rows {
				hits = append(hits, Hit{id, r.ID, r.Title + " " + r.Detail})
			}
		}
		data, e := json.Marshal(hits)
		if e != nil {
			return nil, e
		}
		key := remote.Digest("index/" + id)
		objects[key] = data
		manifest[key] = remote.Digest(string(data))
	}
	objects[remote.Digest("manifest/v1")], e = json.Marshal(manifest)
	if e != nil {
		return nil, e
	}
	objects[remote.Digest("vault/v1")], e = json.Marshal(packet)
	return objects, e
}
