import {DatabaseSync} from "node:sqlite";
import {readFile, readdir} from "node:fs/promises";
import {describe, expect, it} from "vitest";

describe("content sync migration", () => {
  it("seeds existing live/deleted content and advances versions beyond seeded rows", async () => {
    const database = new DatabaseSync(":memory:");
    const directory = new URL("../../migrations/", import.meta.url);
    const names = (await readdir(directory)).filter(name => name.endsWith(".sql")).sort();
    for (const name of names.filter(name => name < "0028_content_sync.sql")) database.exec(await readFile(new URL(name, directory), "utf8"));
    database.exec(`INSERT INTO items(id, status, data, content_text) VALUES ('a', 1, '{}', 'text'), ('b', 3, '{}', 'deleted');
      INSERT INTO tags(id, name, name_key, slug, created_at, updated_at, deleted_at) VALUES
        ('t', 'Tag', 'tag', 'tag', '2026-01-01', '2026-01-01', NULL),
        ('deleted-tag', 'Deleted', 'deleted', 'deleted', '2026-01-01', '2026-01-01', '2026-01-01');
      INSERT INTO item_tags VALUES ('a', 't');`);
    database.exec(await readFile(new URL("0028_content_sync.sql", directory), "utf8"));
    expect(database.prepare("SELECT count(*) AS n, count(DISTINCT version) AS versions, max(version) AS watermark FROM content_sync_state").get()).toEqual({n: 4, versions: 4, watermark: 4});
    expect(database.prepare("SELECT entity_id FROM content_sync_state WHERE deleted = 1 ORDER BY entity_id").all()).toEqual([{entity_id: "b"}, {entity_id: "deleted-tag"}]);
    database.exec("UPDATE items SET content_text = 'new' WHERE id = 'a'; DELETE FROM item_tags WHERE item_id = 'a'; DELETE FROM items WHERE id = 'a';");
    const state = database.prepare("SELECT version, deleted FROM content_sync_state WHERE entity_type = 'item' AND entity_id = 'a'").get();
    expect(Number(state?.version)).toBeGreaterThan(4); expect(state?.deleted).toBe(1);
    expect(database.prepare("SELECT version FROM content_sync_clock").get()?.version).toBe(state?.version);
    database.close();
  });
});
