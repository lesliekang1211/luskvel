-- +goose Up
CREATE TABLE archives(id TEXT PRIMARY KEY, doc TEXT NOT NULL, parent TEXT NOT NULL, title TEXT NOT NULL,
 rev INTEGER NOT NULL, pos INTEGER NOT NULL, created INTEGER NOT NULL, name TEXT NOT NULL, reason TEXT NOT NULL);
CREATE INDEX archive_index ON archives(doc,created);
CREATE TABLE fragments(hash TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload)));
CREATE TABLE parts(version TEXT NOT NULL REFERENCES archives(id) ON DELETE CASCADE, pos INTEGER NOT NULL,
 block TEXT NOT NULL, hash TEXT NOT NULL REFERENCES fragments(hash), PRIMARY KEY(version,block));
CREATE INDEX by_fragment ON parts(hash);
CREATE TABLE bin(batch TEXT NOT NULL, version TEXT PRIMARY KEY REFERENCES archives(id),
 block TEXT NOT NULL, depth INTEGER NOT NULL);
CREATE INDEX bin_batch ON bin(batch);
CREATE TABLE checkpoints(doc TEXT PRIMARY KEY, rev INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE assets(hash TEXT PRIMARY KEY);
CREATE TABLE attachments(block TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,hash TEXT NOT NULL REFERENCES assets(hash), name TEXT NOT NULL, PRIMARY KEY(block,hash));
CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT INTO preferences VALUES ('retention','30');
