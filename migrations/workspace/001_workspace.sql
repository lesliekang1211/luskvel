-- +goose Up
CREATE TABLE notebooks(
 id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL,
 default_policy TEXT NOT NULL DEFAULT 'local' CHECK(default_policy='local')
);
CREATE TABLE documents(
 id TEXT PRIMARY KEY NOT NULL,
 notebook_id TEXT NOT NULL REFERENCES notebooks(id),
 parent_id TEXT, title TEXT NOT NULL, sort_key INTEGER NOT NULL,
 rev INTEGER NOT NULL DEFAULT 0,
 UNIQUE(notebook_id,id),
 FOREIGN KEY(notebook_id,parent_id) REFERENCES documents(notebook_id,id),
 CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE INDEX children ON documents(parent_id,sort_key,id);
CREATE TABLE blocks(
 id TEXT PRIMARY KEY NOT NULL,
 doc_id TEXT NOT NULL REFERENCES documents(id),
 kind TEXT NOT NULL CHECK(kind IN ('paragraph','heading','python','formula')),
 sort_key INTEGER NOT NULL,
 content_json TEXT NOT NULL CHECK(json_valid(content_json) AND json_extract(content_json,'$.schemaVersion') IS 1),
 rev INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ordered_blocks ON blocks(doc_id,sort_key,id);
CREATE TABLE workspace(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT NOT NULL UNIQUE,
 active_doc TEXT NOT NULL REFERENCES documents(id)
);
