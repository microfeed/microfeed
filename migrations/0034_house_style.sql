-- House style: one row of typed, site-wide conventions. A NULL convention
-- means the author has not chosen it, so its rule does not run and an existing
-- archive is unchanged. Quote style is the one defaulted convention: the
-- pre-publish checklist already treated curly quotes as the house style.
--
-- Exceptions are scoped to one item and one exact occurrence. `context` is the
-- surrounding text, not an index, so an unrelated edit earlier in the draft
-- does not silence a different occurrence. Both tables are additive and
-- disposable: deleting every row costs re-teaching preferences, never item
-- content, and nothing here appears in the public feed or API item shape.

CREATE TABLE IF NOT EXISTS house_style (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  spelling_variant TEXT CHECK (spelling_variant IN ('us', 'uk')),
  quote_style TEXT CHECK (quote_style IN ('curly', 'straight')),
  dash_style TEXT CHECK (dash_style IN ('em', 'en', 'hyphen')),
  serial_comma TEXT CHECK (serial_comma IN ('always', 'never')),
  number_style TEXT CHECK (number_style IN ('words', 'digits')),
  heading_capitalization TEXT CHECK (heading_capitalization IN ('title', 'sentence')),
  date_format TEXT CHECK (date_format IN ('us', 'uk', 'iso')),
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS style_exceptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  field TEXT NOT NULL DEFAULT 'description' CHECK (field IN ('description', 'title')),
  rule TEXT NOT NULL,
  original TEXT NOT NULL,
  context TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (item_id, field, rule, original, context)
);

CREATE INDEX IF NOT EXISTS style_exceptions_item
ON style_exceptions (item_id);
