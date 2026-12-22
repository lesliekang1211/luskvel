-- +goose Up
CREATE TABLE documents(id INTEGER PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 0);
CREATE TABLE blocks(id INTEGER PRIMARY KEY, doc INTEGER NOT NULL REFERENCES documents(id), body TEXT NOT NULL);
CREATE INDEX by_doc ON blocks(doc);
INSERT INTO documents(id) VALUES(1);
INSERT INTO blocks VALUES(1,1,'研究光的传播。'),(2,1,'print(sum(range(10)))'),(3,1,'E = mc^2');
-- +goose Down
DROP TABLE blocks;
DROP TABLE documents;
