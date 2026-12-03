-- Alternative text for media assets. A description is written once on the
-- asset, so reusing an image carries it into every post, and any item can
-- override it for that post alone. `decorative` marks an image that should
-- render an empty alt instead of invented filler.
--
-- Additive and disposable: existing rows keep working with no description, and
-- deleting either value costs a re-description, never correctness. Neither
-- column and neither table is read by the public feed or API contract.

ALTER TABLE media_library
ADD COLUMN alt_text TEXT;

ALTER TABLE media_library
ADD COLUMN decorative INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS item_image_alt_text (
  item_id TEXT NOT NULL,
  media_url TEXT NOT NULL,
  alt_text TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (item_id, media_url)
);
