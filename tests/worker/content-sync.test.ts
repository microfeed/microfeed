import {env} from "cloudflare:workers";
import type {APIContext} from "astro";
import {beforeEach, describe, expect, it} from "vitest";
import {syncContent, SYNC_PAGE_SQL} from "@/server/sync/service";
import {syncContentOperation} from "@/server/sync/operation";
import {apiSyncResponseSchema} from "@/shared/ApiSchemas";
import {CONTENT_SYNC_PAGE_BYTES} from "@/shared/ContentSync";
import {MCP_TOOLS} from "@/server/mcp/tools";
import {GET} from "@/pages/api/v1/sync/index";
import {onRequest} from "@/middleware";
import {createApiKey, updateApiAccessSettings} from "@/server/api/api-keys";

const ORIGIN = "https://sync.example.com";
const request = () => new Request(`${ORIGIN}/api/v1/sync/`);
const read = (cursor?: string, limit = 100) => syncContent(env.FEED_DB, request(), {...(cursor ? {cursor} : {}), limit});
async function item(id: string, status = 1, title = id, description = `<p>${id}</p>`) {
  await env.FEED_DB.prepare("INSERT INTO items (id, status, data, content_text) VALUES (?, ?, ?, ?)")
    .bind(id, status, JSON.stringify({title, description, guid: id, image: "https://media.example/cover.jpg", mediaFile: {category: "audio", url: "https://media.example/episode.mp3"}, private_setting: "must not export"}), title).run();
}
async function tag(id: string) {
  await env.FEED_DB.prepare("INSERT INTO tags (id, name, name_key, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, id, id, id, "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z").run();
}
beforeEach(async () => {
  await env.FEED_DB.exec("DELETE FROM item_tags; DELETE FROM tag_paths; DELETE FROM tags; DELETE FROM items; DELETE FROM item_paths; DELETE FROM content_sync_state; UPDATE content_sync_clock SET version = 0, epoch = lower(hex(randomblob(16))) WHERE id = 1;");
});

describe("item/tag read sync", () => {
  it("bootstraps every live status and unused tag, with stable IDs and complete text", async () => {
    await item("published", 1); await item("draft", 2); await item("unlisted", 4); await item("deleted", 3);
    await tag("used"); await tag("unused");
    await env.FEED_DB.prepare("INSERT INTO item_tags VALUES ('draft', 'used')").run();
    let page = await read(undefined, 2);
    const all = [page];
    while (page.has_more) {page = await read(page.cursor, 2); all.push(page);}
    all.forEach(value => expect(apiSyncResponseSchema.safeParse(value).success).toBe(true));
    const items = all.flatMap(value => value.items);
    expect(items.map(value => value.id).sort()).toEqual(["draft", "published", "unlisted"]);
    expect(items.find(value => value.id === "draft")).toMatchObject({status: "unpublished", content_html: "<p>draft</p>", content_text: "draft", tag_ids: ["used"]});
    expect(items[0]?.metadata).not.toHaveProperty("private_setting");
    expect(items[0]?.metadata.mediaFile).toEqual({category: "audio", url: "https://media.example/episode.mp3"});
    expect(all.flatMap(value => value.tags).map(value => value.id).sort()).toEqual(["unused", "used"]);
    expect(all.flatMap(value => value.deleted_items)).toContain("deleted");
    const idle = await read(page.cursor);
    expect(idle).toMatchObject({items: [], tags: [], deleted_items: [], deleted_tags: [], has_more: false});
  });

  it("keeps only latest states and captures same-timestamp edits, memberships and hard deletions", async () => {
    await item("a"); await item("b"); await tag("t");
    const initial = await read();
    await env.FEED_DB.prepare("UPDATE items SET data = ? WHERE id = 'a'").bind(JSON.stringify({title: "one", description: "first"})).run();
    await env.FEED_DB.prepare("UPDATE items SET data = ? WHERE id = 'a'").bind(JSON.stringify({title: "two", description: "latest"})).run();
    await env.FEED_DB.prepare("INSERT INTO item_tags VALUES ('a', 't')").run();
    await env.FEED_DB.prepare("DELETE FROM items WHERE id = 'b'").run();
    let delta = await read(initial.cursor);
    expect(delta.items).toHaveLength(1);
    expect(delta.items[0]).toMatchObject({id: "a", title: "two", content_html: "latest", tag_ids: ["t"]});
    expect(delta.deleted_items).toEqual(["b"]);
    expect((await env.FEED_DB.prepare("SELECT count(*) AS n FROM content_sync_state WHERE entity_type = 'item' AND entity_id = 'a'").first<{n: number}>())?.n).toBe(1);
    await env.FEED_DB.batch([
      env.FEED_DB.prepare("DELETE FROM item_tags WHERE tag_id = 't'"),
      env.FEED_DB.prepare("UPDATE tags SET deleted_at = CURRENT_TIMESTAMP WHERE id = 't'"),
    ]);
    delta = await read(delta.cursor);
    expect(delta.items[0]?.tag_ids).toEqual([]);
    expect(delta.deleted_tags).toEqual(["t"]);
  });

  it("returns tag renames alone and rolls back sync state with a failed source transaction", async () => {
    await item("a"); await tag("t");
    await env.FEED_DB.prepare("INSERT INTO item_tags VALUES ('a', 't')").run();
    const initial = await read();
    await env.FEED_DB.prepare("UPDATE tags SET name = 'Renamed' WHERE id = 't'").run();
    const renamed = await read(initial.cursor);
    expect(renamed.items).toEqual([]); expect(renamed.tags[0]?.name).toBe("Renamed");
    const before = await env.FEED_DB.prepare("SELECT version FROM content_sync_clock").first();
    await expect(env.FEED_DB.batch([
      env.FEED_DB.prepare("UPDATE items SET content_text = 'must roll back' WHERE id = 'a'"),
      env.FEED_DB.prepare("INSERT INTO item_tags VALUES ('a', 'missing-tag')"),
    ])).rejects.toThrow();
    expect(await env.FEED_DB.prepare("SELECT version FROM content_sync_clock").first()).toEqual(before);
    expect((await read(renamed.cursor)).items).toEqual([]);
  });

  it("does not lose records that move beyond a fixed paging boundary", async () => {
    await item("a"); await item("b"); await item("c");
    const first = await read(undefined, 1);
    expect(first.items[0]?.id).toBe("a");
    await env.FEED_DB.prepare("UPDATE items SET data = '{\"title\":\"changed\"}' WHERE id = 'b'").run();
    await item("d");
    const remainder = await read(first.cursor);
    expect(remainder.items.map(x => x.id)).toEqual(["c"]);
    expect(remainder.has_more).toBe(false);
    const next = await read(remainder.cursor);
    expect(next.items.map(x => x.id)).toEqual(["b", "d"]);
    // A failed page can be retried from the previously committed cursor.
    expect(await read(remainder.cursor)).toEqual(next);
  });

  it("invalidates restored/cross-instance cursors and preserves an explicit protocol error", async () => {
    const first = await read();
    await expect(syncContent(env.FEED_DB, new Request("https://other.example/api/v1/sync/"), {cursor: first.cursor})).rejects.toMatchObject({code: "sync_reset_required", status: 409});
    await env.FEED_DB.prepare("UPDATE content_sync_clock SET epoch = lower(hex(randomblob(16)))").run();
    await expect(read(first.cursor)).rejects.toMatchObject({code: "sync_reset_required", status: 409});
    await expect(read("bad-cursor")).rejects.toMatchObject({code: "invalid_sync_cursor", status: 400});
    await expect(syncContent(env.FEED_DB, request(), {sync_version: 2})).rejects.toMatchObject({code: "sync_upgrade_required", status: 426});
  });

  it("bounds large-body pages and uses the version index for small deltas", async () => {
    const statements = Array.from({length: 500}, (_, i) => env.FEED_DB.prepare("INSERT INTO items (id, status, data, content_text) VALUES (?, 2, '{}', '')").bind(`bulk${i}`));
    await env.FEED_DB.batch(statements);
    const before = (await env.FEED_DB.prepare("SELECT version FROM content_sync_clock").first<{version: number}>())!.version;
    await env.FEED_DB.prepare("UPDATE items SET content_text = 'changed' WHERE id = 'bulk1'").run();
    const after = (await env.FEED_DB.prepare("SELECT version FROM content_sync_clock").first<{version: number}>())!.version;
    const page = await env.FEED_DB.prepare(SYNC_PAGE_SQL).bind(before, after, 100, CONTENT_SYNC_PAGE_BYTES).all();
    expect(page.results).toHaveLength(1);
    expect(page.meta.rows_read).toBeLessThan(30);
    const plan = await env.FEED_DB.prepare(`EXPLAIN QUERY PLAN ${SYNC_PAGE_SQL}`).bind(before, after, 100, CONTENT_SYNC_PAGE_BYTES).all<{detail: string}>();
    expect(plan.results.some(row => row.detail.includes("content_sync_version") && row.detail.includes("SEARCH"))).toBe(true);
    let bootstrap = await read();
    while (bootstrap.has_more) bootstrap = await read(bootstrap.cursor);
    const cursor = bootstrap.cursor;
    await item("large1", 2, "large", "x".repeat(CONTENT_SYNC_PAGE_BYTES));
    await item("large2", 2, "large", "y".repeat(CONTENT_SYNC_PAGE_BYTES));
    const large = await read(cursor);
    expect(large.items).toHaveLength(1); expect(large.has_more).toBe(true);
    expect((await read(large.cursor)).items).toHaveLength(1);
  });

  it("serves the same operation over HTTP/MCP and authorizes without loading the feed", async () => {
    await item("only");
    const context = {request: request(), query: new URLSearchParams(), params: {}, locals: {}, origin: "api" as const};
    const http = await GET({request: request(), locals: {}, params: {}} as APIContext) as Response;
    const tool = MCP_TOOLS.find(x => x.name === "sync_content")!;
    expect(tool.scope).toBe("content:read"); expect(tool.readOnly).toBe(true);
    expect(await http.json()).toEqual((await tool.operation(context)).data);
    expect((await syncContentOperation({...context, query: new URLSearchParams({cursor: "bad"})})).status).toBe(400);
    await updateApiAccessSettings(env.FEED_DB, {enabled: true, publicDocsEnabled: false});
    const key = await createApiKey(env.FEED_DB, {name: "Sync test", scopes: ["content:read"]});
    const req = new Request(request(), {headers: {authorization: `Bearer ${key.apiKey}`}});
    const apiContext = {request: req, url: new URL(req.url), params: {}, locals: {}} as APIContext;
    const response = await onRequest(apiContext, async () => GET(apiContext)) as Response;
    expect(response.status).toBe(200);
    expect(apiContext.locals.feedDb).toBeUndefined();
  });

  it("can mirror pages into SQLite and run random, latest and tag queries locally", async () => {
    await item("review-a"); await item("review-b"); await tag("review-tag");
    await env.FEED_DB.prepare("INSERT INTO item_tags VALUES ('review-a', 'review-tag')").run();
    await env.FEED_DB.exec("CREATE TABLE test_local_items(id TEXT PRIMARY KEY, title TEXT, published TEXT); CREATE TABLE test_local_tags(id TEXT PRIMARY KEY); CREATE TABLE test_local_memberships(item_id TEXT, tag_id TEXT, PRIMARY KEY(item_id, tag_id)); CREATE TABLE test_local_cursor(cursor TEXT);");
    let page = await read(undefined, 1);
    while (true) {
      const statements: D1PreparedStatement[] = [];
      for (const value of page.items) {
        statements.push(env.FEED_DB.prepare("INSERT OR REPLACE INTO test_local_items VALUES (?, ?, ?)").bind(value.id, value.title, value.date_published));
        statements.push(env.FEED_DB.prepare("DELETE FROM test_local_memberships WHERE item_id = ?").bind(value.id));
        for (const tagId of value.tag_ids) statements.push(env.FEED_DB.prepare("INSERT INTO test_local_memberships VALUES (?, ?)").bind(value.id, tagId));
      }
      for (const value of page.tags) statements.push(env.FEED_DB.prepare("INSERT OR REPLACE INTO test_local_tags VALUES (?)").bind(value.id));
      statements.push(env.FEED_DB.prepare("DELETE FROM test_local_cursor"), env.FEED_DB.prepare("INSERT INTO test_local_cursor VALUES (?)").bind(page.cursor));
      await env.FEED_DB.batch(statements);
      if (!page.has_more) break;
      page = await read(page.cursor, 1);
    }
    expect(await env.FEED_DB.prepare("SELECT id FROM test_local_items ORDER BY RANDOM() LIMIT 1").first()).not.toBeNull();
    expect((await env.FEED_DB.prepare("SELECT id FROM test_local_items ORDER BY published DESC, id LIMIT 10").all()).results).toHaveLength(2);
    expect((await env.FEED_DB.prepare("SELECT item_id FROM test_local_memberships WHERE tag_id = 'review-tag'").all()).results).toEqual([{item_id: "review-a"}]);
  });
});
