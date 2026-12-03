-- Second reader: one dismissal per item, draft, and question. A dismissal is
-- scoped to the exact draft it was raised for, so editing the item brings the
-- observation back and reopening the unchanged draft keeps it hidden. The
-- table is additive and disposable: deleting every row costs re-reading a few
-- questions, never item content, and nothing here appears in the public feed or
-- API item shape.

CREATE TABLE IF NOT EXISTS second_reader_dismissals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  draft_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (
    'unsupported-claim', 'undefined-term', 'repetition', 'structural-gap'
  )),
  paragraph INTEGER NOT NULL CHECK (paragraph >= 1),
  question TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (item_id, draft_hash, kind, paragraph, question)
);
