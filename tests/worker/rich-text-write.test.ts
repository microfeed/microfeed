import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {STATUSES} from "@/shared/Constants";
import FeedDb from "@/server/feed/FeedDb";
import FeedCrudManager from "@/server/feed/FeedCrudManager";
import {createItem, updateItem} from "@/server/items/service";
import {createPage, updatePage} from "@/server/pages/service";

const ORIGIN = "https://feed.example.com";
const ITEM_ID = "richtext-item-0001";
const PAGE_SLUG = "richtext-page";
const HOSTILE_HTML =
  '<p>Safe</p><script>alert(1)</script>' +
  '<xmp><script>alert(2)</script></xmp>' +
  '<img src="x.png" onerror="alert(1)">';
const SANITIZED_HTML = '<p>Safe</p><img src="x.png">';

async function database(pathname = "/"): Promise<FeedDb> {
  const request = new Request(`${ORIGIN}${pathname}`);
  const db = new FeedDb(env, request);
  await db.getContent();
  return db;
}

async function storedItem(): Promise<{
  content_text: string;
  data: string;
} | null> {
  return await env.FEED_DB.prepare(
    "SELECT content_text, data FROM items WHERE id = ?",
  ).bind(ITEM_ID).first();
}

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM items WHERE id = ?").bind(ITEM_ID),
    env.FEED_DB.prepare(
      "DELETE FROM page_paths WHERE slug = ? COLLATE NOCASE",
    ).bind(PAGE_SLUG),
    env.FEED_DB.prepare(
      "DELETE FROM pages WHERE slug = ? COLLATE NOCASE",
    ).bind(PAGE_SLUG),
  ]);
  await env.FEED_DB.prepare(
    "INSERT INTO settings (category, data) VALUES ('access', ?) " +
      "ON CONFLICT(category) DO UPDATE SET data = excluded.data",
  ).bind(JSON.stringify({currentPolicy: "public"})).run();
});

describe("rich text is sanitised when written", () => {
  it("sanitises every item row written through the dashboard feed path", async () => {
    const db = await database();

    await db.putContent({item: {
      description: HOSTILE_HTML,
      id: ITEM_ID,
      pubDateMs: Date.now(),
      status: STATUSES.PUBLISHED,
      title: "Dashboard item",
    }});

    const row = await storedItem();
    expect(row?.content_text).toBe("Safe");
    expect(JSON.parse(row!.data)).toMatchObject({
      description: SANITIZED_HTML,
    });
  });

  it("sanitises item creates and updates from the transport-neutral service", async () => {
    const request = new Request(`${ORIGIN}/api/v1/items/${ITEM_ID}/`);
    const db = new FeedDb(env, request);
    const content = await db.getContent();
    const crud = new FeedCrudManager(content, db, request);

    await createItem(crud, {
      content_html: HOSTILE_HTML,
      title: "Created item",
    }, ITEM_ID);

    let row = await storedItem();
    expect(row?.content_text).toBe("Safe");
    expect(JSON.parse(row!.data)).toMatchObject({
      description: SANITIZED_HTML,
    });

    await updateItem(db, crud, ITEM_ID, {
      content_html: '<p>Updated</p><a href="javascript:alert(1)">link</a>',
    });

    row = await storedItem();
    expect(row?.content_text).toBe("Updated\nlink");
    expect(JSON.parse(row!.data)).toMatchObject({
      description: "<p>Updated</p><a>link</a>",
    });
  });

  it("sanitises Page creates and updates, including legacy stored HTML", async () => {
    const request = new Request(`${ORIGIN}/${PAGE_SLUG}/`);
    const db = await database(`/${PAGE_SLUG}/`);

    const page = await createPage(db, request, {
      content_html: HOSTILE_HTML,
      show_in_navigation: false,
      slug: PAGE_SLUG,
      status: "unpublished",
      title: "Rich text Page",
    });

    let row = await env.FEED_DB.prepare(
      "SELECT content_html, content_text FROM pages WHERE id = ?",
    ).bind(page.id).first<{content_html: string; content_text: string}>();
    expect(row).toEqual({
      content_html: SANITIZED_HTML,
      content_text: "Safe",
    });

    await updatePage(db, request, page.id, {
      content_html: '<blockquote>Updated</blockquote>' +
        '<iframe src="http://player.example/embed"></iframe>',
    });

    row = await env.FEED_DB.prepare(
      "SELECT content_html, content_text FROM pages WHERE id = ?",
    ).bind(page.id).first<{content_html: string; content_text: string}>();
    expect(row).toEqual({
      content_html: "<blockquote>Updated</blockquote>",
      content_text: "Updated",
    });

    await env.FEED_DB.prepare(
      "UPDATE pages SET content_html = ?, content_text = ? WHERE id = ?",
    ).bind(HOSTILE_HTML, "Safe", page.id).run();
    await updatePage(db, request, page.id, {title: "Renamed Page"});

    row = await env.FEED_DB.prepare(
      "SELECT content_html, content_text FROM pages WHERE id = ?",
    ).bind(page.id).first<{content_html: string; content_text: string}>();
    expect(row).toEqual({
      content_html: SANITIZED_HTML,
      content_text: "Safe",
    });
  });
});
