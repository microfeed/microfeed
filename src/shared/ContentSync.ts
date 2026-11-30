export const CONTENT_SYNC_VERSION = 1;
export const CONTENT_SYNC_PAGE_LIMIT = 100;
export const CONTENT_SYNC_PAGE_BYTES = 512 * 1024;

export const CONTENT_SYNC_ERRORS = {
  RESET: "sync_reset_required",
  UPGRADE: "sync_upgrade_required",
  INVALID: "invalid_sync_cursor",
} as const;

// Run after importing source rows and before installing source triggers.
// Portable snapshots intentionally contain no sync history from the source site.
export const CONTENT_SYNC_REBUILD_SQL = `
DELETE FROM content_sync_state;
DELETE FROM content_sync_clock;
INSERT INTO content_sync_clock VALUES (1, lower(hex(randomblob(16))), 0);
INSERT INTO content_sync_state
SELECT 'item', id, row_number() OVER (ORDER BY id), coalesce(status = 3, 1) FROM items;
UPDATE content_sync_clock SET version = (SELECT count(*) FROM content_sync_state) WHERE id = 1;
INSERT INTO content_sync_state
SELECT 'tag', id, (SELECT version FROM content_sync_clock WHERE id = 1) + row_number() OVER (ORDER BY id), deleted_at IS NOT NULL FROM tags;
UPDATE content_sync_clock SET version = (SELECT count(*) FROM content_sync_state) WHERE id = 1;
`;
