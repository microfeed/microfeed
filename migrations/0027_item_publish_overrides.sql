-- An override is the author's explicit decision to publish despite blocking
-- checklist findings. Rows are an audit record only: they are never read by the
-- editor gate or the public feed, and deleting them costs history, not
-- correctness. The findings are stored as JSON so the exact suppressed set
-- survives later rule changes.

CREATE TABLE IF NOT EXISTS item_publish_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  findings TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS item_publish_overrides_item
ON item_publish_overrides (item_id, created_at_ms);
