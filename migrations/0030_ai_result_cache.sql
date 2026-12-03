-- AI result cache: model results keyed by task, item, and a hash of the exact
-- request context. Distinct drafts of one item keep separate entries, so
-- checking paragraph A, then B, then A again still finds A's result. Editing a
-- draft simply produces a new key that misses; the previous entry is harmless.
-- Deleting every row costs latency, never correctness, and no public route
-- reads this table.

CREATE TABLE IF NOT EXISTS ai_result_cache (
  task TEXT NOT NULL,
  item_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (task, item_id, content_hash)
);
