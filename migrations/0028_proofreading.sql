-- Proofreading: the spelling variant, the author's personal words, and the
-- suggestions they rejected per item. All three are additive and disposable:
-- deleting every row costs re-teaching preferences, never item content.

ALTER TABLE ai_settings
ADD COLUMN spelling_variant TEXT NOT NULL DEFAULT 'us'
CHECK (spelling_variant IN ('us', 'uk'));

-- One shared word list: a word accepted here is accepted in every item.
CREATE TABLE IF NOT EXISTS spelling_dictionary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A rejection is scoped to the item. The same suggestion in another item is
-- still offered; only the author's decision for this draft is remembered.
CREATE TABLE IF NOT EXISTS proofreading_rejections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  original TEXT NOT NULL,
  replacement TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (item_id, original, replacement, category)
);

CREATE INDEX IF NOT EXISTS proofreading_rejections_item
ON proofreading_rejections (item_id);
