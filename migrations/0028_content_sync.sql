-- Compact latest-state tracking; source content remains authoritative.
CREATE TABLE content_sync_clock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  epoch TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0 AND version < 9007199254740991)
);
INSERT INTO content_sync_clock VALUES (1, lower(hex(randomblob(16))), 0);
CREATE TABLE content_sync_state (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('item', 'tag')),
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
  PRIMARY KEY (entity_type, entity_id)
);
CREATE UNIQUE INDEX content_sync_version ON content_sync_state(version);
INSERT INTO content_sync_state
SELECT 'item', id, row_number() OVER (ORDER BY id), coalesce(status = 3, 1) FROM items;
UPDATE content_sync_clock SET version = (SELECT count(*) FROM content_sync_state) WHERE id = 1;
INSERT INTO content_sync_state
SELECT 'tag', id, (SELECT version FROM content_sync_clock WHERE id = 1) + row_number() OVER (ORDER BY id), deleted_at IS NOT NULL FROM tags;
UPDATE content_sync_clock SET version = (SELECT count(*) FROM content_sync_state) WHERE id = 1;
CREATE TRIGGER items_content_sync_insert AFTER INSERT ON items BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', NEW.id, (SELECT version FROM content_sync_clock WHERE id = 1), coalesce(NEW.status = 3, 1))
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER items_content_sync_update AFTER UPDATE ON items BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', NEW.id, (SELECT version FROM content_sync_clock WHERE id = 1), coalesce(NEW.status = 3, 1))
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER items_content_sync_delete AFTER DELETE ON items BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', OLD.id, (SELECT version FROM content_sync_clock WHERE id = 1), 1)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER items_content_sync_old_id AFTER UPDATE OF id ON items WHEN OLD.id != NEW.id BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', OLD.id, (SELECT version FROM content_sync_clock WHERE id = 1), 1)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER tags_content_sync_insert AFTER INSERT ON tags BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('tag', NEW.id, (SELECT version FROM content_sync_clock WHERE id = 1), NEW.deleted_at IS NOT NULL)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER tags_content_sync_update AFTER UPDATE ON tags BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('tag', NEW.id, (SELECT version FROM content_sync_clock WHERE id = 1), NEW.deleted_at IS NOT NULL)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER tags_content_sync_delete AFTER DELETE ON tags BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('tag', OLD.id, (SELECT version FROM content_sync_clock WHERE id = 1), 1)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER tags_content_sync_old_id AFTER UPDATE OF id ON tags WHEN OLD.id != NEW.id BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('tag', OLD.id, (SELECT version FROM content_sync_clock WHERE id = 1), 1)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER item_tags_content_sync_insert AFTER INSERT ON item_tags
WHEN EXISTS (SELECT 1 FROM items WHERE id = NEW.item_id AND status != 3) BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', NEW.item_id, (SELECT version FROM content_sync_clock WHERE id = 1), 0)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER item_tags_content_sync_delete AFTER DELETE ON item_tags
WHEN EXISTS (SELECT 1 FROM items WHERE id = OLD.item_id AND status != 3) BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', OLD.item_id, (SELECT version FROM content_sync_clock WHERE id = 1), 0)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER item_tags_content_sync_update_old AFTER UPDATE ON item_tags
WHEN EXISTS (SELECT 1 FROM items WHERE id = OLD.item_id AND status != 3) BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', OLD.item_id, (SELECT version FROM content_sync_clock WHERE id = 1), 0)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
CREATE TRIGGER item_tags_content_sync_update_new AFTER UPDATE ON item_tags
WHEN EXISTS (SELECT 1 FROM items WHERE id = NEW.item_id AND status != 3) BEGIN
  UPDATE content_sync_clock SET version = version + 1 WHERE id = 1;
  INSERT INTO content_sync_state(entity_type, entity_id, version, deleted)
  VALUES ('item', NEW.item_id, (SELECT version FROM content_sync_clock WHERE id = 1), 0)
  ON CONFLICT(entity_type, entity_id) DO UPDATE SET version = excluded.version, deleted = excluded.deleted;
END;
