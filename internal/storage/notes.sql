-- name: ReadNote :many
SELECT body,rev FROM blocks JOIN documents ON doc=documents.id WHERE doc=1 ORDER BY blocks.id;
-- name: Advance :execrows
UPDATE documents SET rev=rev+1 WHERE id=1 AND rev=?;
-- name: Edit :execrows
UPDATE blocks SET body=? WHERE id=? AND doc=1;
