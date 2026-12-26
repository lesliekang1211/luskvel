-- +goose Up
CREATE TABLE runs(
 id TEXT PRIMARY KEY, doc TEXT NOT NULL, placement TEXT NOT NULL, source TEXT NOT NULL,
 session TEXT NOT NULL, ordinal INTEGER NOT NULL, started INTEGER NOT NULL, elapsed INTEGER NOT NULL,
 state TEXT NOT NULL, environment TEXT NOT NULL, payload TEXT REFERENCES assets(hash),
 starred INTEGER NOT NULL DEFAULT 0);
CREATE INDEX run_position ON runs(doc,placement,started DESC);
CREATE TABLE run_heads(doc TEXT NOT NULL,placement TEXT NOT NULL,display TEXT,keep INTEGER NOT NULL DEFAULT 5,
 PRIMARY KEY(doc,placement));
