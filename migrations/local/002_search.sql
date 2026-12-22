-- +goose Up
CREATE VIRTUAL TABLE search USING fts5(body, tokenize='trigram');
-- +goose Down
DROP TABLE search;
