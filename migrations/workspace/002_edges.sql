-- +goose Up
CREATE TABLE edges(
 slot TEXT PRIMARY KEY NOT NULL,
 src TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
 target TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('ref','embed')),
 UNIQUE(src,target,kind)
);
CREATE INDEX incoming ON edges(target,kind);
