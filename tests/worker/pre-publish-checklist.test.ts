import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it} from "vitest";

import {checkApiItem} from "@/server/api/handlers";
import {recordAdminPublishOverride} from "@/server/admin/checklist-handlers";
import {
  listPublishOverrides,
  loadChecklistContext,
  recordPublishOverride,
} from "@/server/items/checklist";
import {apiChecklistResponseSchema} from "@/shared/ApiSchemas";
import {API_BASE_PATH} from "@/shared/ApiVersion";
import type {ChecklistFinding} from "@/shared/PrePublishChecklist";

const ORIGIN = "https://feed.example.com";
const ITEM_ID = "checkitem01";
const OTHER_ITEM_ID = "otheritem01";
const PAGE_ID = "checkpage01";
const SERIES_ID = "checkseries01";
const CATEGORY_ID = "checkcategory01";

function overrideRequest(body: unknown): Request {
  return new Request(
    "https://feed.example.com/admin/ajax/items/publish-override",
    {
      body: JSON.stringify(body),
      headers: {"content-type": "application/json"},
      method: "POST",
    },
  );
}

const blockingFinding: ChecklistFinding = {
  field: "title",
  message: "A title is required.",
  rule: "missing-title",
  severity: "block",
};

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare(
      "DELETE FROM item_publish_overrides WHERE item_id IN (?, ?)",
    ).bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare("DELETE FROM item_categories WHERE item_id IN (?, ?)")
      .bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare("DELETE FROM item_series WHERE item_id IN (?, ?)")
      .bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare("DELETE FROM items WHERE id IN (?, ?)")
      .bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare("DELETE FROM item_paths WHERE item_id IN (?, ?)")
      .bind(ITEM_ID, OTHER_ITEM_ID),
    env.FEED_DB.prepare("DELETE FROM page_paths WHERE page_id = ?")
      .bind(PAGE_ID),
    env.FEED_DB.prepare("DELETE FROM pages WHERE id = ?").bind(PAGE_ID),
    env.FEED_DB.prepare("DELETE FROM categories WHERE id = ?")
      .bind(CATEGORY_ID),
    env.FEED_DB.prepare("DELETE FROM series WHERE id = ?").bind(SERIES_ID),
  ]);
});

describe("publish override audit", () => {
  it("records the item, the suppressed findings, and a timestamp", async () => {
    const result = await recordPublishOverride(env.FEED_DB, {
      findings: [blockingFinding],
      itemId: ITEM_ID,
    });
    expect(Number.isFinite(result.createdAtMs)).toBe(true);

    const stored = await listPublishOverrides(env.FEED_DB, ITEM_ID);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.itemId).toBe(ITEM_ID);
    expect(stored[0]?.findings).toEqual([blockingFinding]);
    expect(stored[0]?.createdAtMs).toBe(result.createdAtMs);
  });

  it("rejects an override with no findings or an unknown finding shape", async () => {
    for (const body of [
      {findings: [], itemId: ITEM_ID},
      {findings: [{...blockingFinding, rule: "not-a-rule"}], itemId: ITEM_ID},
      {findings: [{...blockingFinding, severity: "info"}], itemId: ITEM_ID},
      {findings: [{...blockingFinding, severity: "warn"}], itemId: ITEM_ID},
      {findings: [blockingFinding], itemId: ""},
      {findings: [blockingFinding], itemId: "a".repeat(12)},
    ]) {
      const response = await recordAdminPublishOverride({
        request: overrideRequest(body),
      } as never);
      expect(response.status).toBe(400);
    }
    expect(await listPublishOverrides(env.FEED_DB, ITEM_ID)).toEqual([]);
  });

  it("records every finding the author suppressed, not just blocking ones", async () => {
    const advisory: ChecklistFinding = {
      field: "description",
      message: "Repeated word “the”.",
      rule: "repeated-words",
      severity: "warn",
    };
    const response = await recordAdminPublishOverride({
      request: overrideRequest({
        findings: [blockingFinding, advisory],
        itemId: ITEM_ID,
      }),
    } as never);
    expect(response.status).toBe(200);
    expect((await listPublishOverrides(env.FEED_DB, ITEM_ID))[0]?.findings)
      .toEqual([blockingFinding, advisory]);
  });
});

describe("server checklist context", () => {
  it("collects other item slugs and the paths that resolve on this site", async () => {
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(ITEM_ID, JSON.stringify({title: "Current"}), "/i/current-post/"),
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(OTHER_ITEM_ID, JSON.stringify({title: "Other"}), "/i/other-post/"),
      env.FEED_DB.prepare(
        "INSERT INTO pages (id, slug, title, status) VALUES (?, ?, ?, 1)",
      ).bind(PAGE_ID, "check-about", "About"),
      env.FEED_DB.prepare(
        "INSERT INTO page_paths (slug, page_id, is_current) VALUES (?, ?, 1)",
      ).bind("check-about", PAGE_ID),
      env.FEED_DB.prepare(
        "INSERT INTO categories (id, name, slug) VALUES (?, ?, ?)",
      ).bind(CATEGORY_ID, "Field notes", "field-notes"),
      env.FEED_DB.prepare(
        "INSERT INTO series (id, kind, name, slug) VALUES (?, 'post', ?, ?)",
      ).bind(SERIES_ID, "Field notes", "field-notes"),
    ]);

    const context = await loadChecklistContext(env.FEED_DB, {
      itemId: ITEM_ID,
    });
    expect(context.knownItemSlugs).toContain("other-post");
    expect(context.knownItemSlugs).not.toContain("current-post");
    for (const pathname of [
      "/",
      "/i/current-post/",
      "/i/current-post/chapters.json",
      "/i/current-post/json/",
      "/i/current-post/rss/",
      "/i/other-post/",
      "/check-about/",
      "/category/field-notes/",
      "/series/post/field-notes/",
      "/robots.txt",
      "/llms.txt",
      "/sitemap.xml",
      "/search.json",
      "/json/openapi.json",
    ]) {
      expect(context.knownPaths).toContain(pathname);
    }
  });

  it("does not treat draft, deleted, or unpublished Page paths as resolvable", async () => {
    const draftItemId = "checkdraft1";
    const deletedItemId = "checkdelet1";
    const draftPageId = "checkdraftpage";
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 2, ?, ?)",
      ).bind(draftItemId, JSON.stringify({title: "Draft"}), "/i/check-draft/"),
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 3, ?, ?)",
      ).bind(deletedItemId, JSON.stringify({title: "Deleted"}), "/i/check-deleted/"),
      env.FEED_DB.prepare(
        "INSERT INTO pages (id, slug, title, status) VALUES (?, ?, ?, 2)",
      ).bind(draftPageId, "check-draft-page", "Draft page"),
      env.FEED_DB.prepare(
        "INSERT INTO page_paths (slug, page_id, is_current) VALUES (?, ?, 1)",
      ).bind("check-draft-page", draftPageId),
    ]);
    try {
      const context = await loadChecklistContext(env.FEED_DB, {
        itemId: ITEM_ID,
      });
      for (const pathname of [
        "/i/check-draft/",
        "/i/check-deleted/",
        "/check-draft-page/",
      ]) {
        expect(context.knownPaths).not.toContain(pathname);
      }
      // Their URLs stay reserved even though a reader would get a 404.
      expect(context.knownItemSlugs).toEqual(expect.arrayContaining([
        "check-draft",
        "check-deleted",
      ]));
    } finally {
      await env.FEED_DB.batch([
        env.FEED_DB.prepare("DELETE FROM items WHERE id IN (?, ?)")
          .bind(draftItemId, deletedItemId),
        env.FEED_DB.prepare("DELETE FROM item_paths WHERE item_id IN (?, ?)")
          .bind(draftItemId, deletedItemId),
        env.FEED_DB.prepare("DELETE FROM pages WHERE id = ?").bind(draftPageId),
        env.FEED_DB.prepare("DELETE FROM page_paths WHERE page_id = ?")
          .bind(draftPageId),
      ]);
    }
  });

  it("keeps the current item's own slug available for its own links", async () => {
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(ITEM_ID, JSON.stringify({title: "Current"}), "/i/current-post/"),
    ]);
    const context = await loadChecklistContext(env.FEED_DB, {
      itemId: ITEM_ID,
    });
    expect(context.knownPaths).toContain("/i/current-post/");
    expect(context.knownItemSlugs).not.toContain("current-post");
  });
});


describe("public checklist endpoint", () => {
  async function check(body: unknown) {
    const response = await checkApiItem({
      request: new Request(`${ORIGIN}${API_BASE_PATH}items/checklist/`, {
        body: JSON.stringify(body),
        headers: {"content-type": "application/json"},
        method: "POST",
      }),
    } as never);
    return {
      body: apiChecklistResponseSchema.nullable().parse(
        response.status === 200 ? await response.json() : null,
      ),
      response,
    };
  }

  it("reports the structural finding the versioned write path cannot express", async () => {
    const {body, response} = await check({
      _microfeed: {seo: {description: "An explicit search description."}},
      categories: ["category-1"],
      content_html: "<p>A clean body.</p>",
      date_published_ms: Date.now() - 1000,
      title: "A clean API item",
    });
    expect(response.status).toBe(200);
    expect(body?.findings).toEqual([{
      field: "categories",
      message: "Choose at least one category.",
      rule: "missing-category",
      severity: "block",
    }]);
  });

  it("does not trust categories the versioned write path would discard", async () => {
    const {body} = await check({
      categories: ["category-1"],
      content_html: "<p>Body.</p>",
      title: "Categories are check-only",
    });
    expect(body?.findings).toContainEqual({
      field: "categories",
      message: "Choose at least one category.",
      rule: "missing-category",
      severity: "block",
    });
  });

  it("surfaces blocking findings without refusing the check", async () => {
    const {body, response} = await check({title: ""});
    expect(response.status).toBe(200);
    expect(body?.findings).toContainEqual({
      field: "title",
      message: "A title is required.",
      rule: "missing-title",
      severity: "block",
    });
  });

  it("rejects an invalid item body", async () => {
    const {response} = await check({title: 5});
    expect(response.status).toBe(400);
  });

  it("detects a slug collision against another item and not against itself", async () => {
    const otherId = "checktaken1";
    const ownId = "checkownit1";
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(otherId, JSON.stringify({title: "Taken"}), "/i/check-taken/"),
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(ownId, JSON.stringify({title: "Own"}), "/i/check-own-post/"),
    ]);
    try {
      const collision = await check({
        _microfeed: {slug: "check-taken"},
      });
      expect(collision.body?.findings).toContainEqual({
        field: "seo.slug",
        message: "The URL slug “check-taken” is already used by another item.",
        rule: "slug-collision",
        severity: "block",
      });

      const own = await check({
        _microfeed: {slug: "check-own-post"},
        id: ownId,
      });
      expect(own.body?.findings).not.toContainEqual(
        expect.objectContaining({rule: "slug-collision"}),
      );
    } finally {
      await env.FEED_DB.batch([
        env.FEED_DB.prepare("DELETE FROM items WHERE id IN (?, ?)")
          .bind(otherId, ownId),
        env.FEED_DB.prepare("DELETE FROM item_paths WHERE item_id IN (?, ?)")
          .bind(otherId, ownId),
      ]);
    }
  });

  it("reads stored category and series assignments for an existing item", async () => {
    await env.FEED_DB.batch([
      env.FEED_DB.prepare(
        "INSERT INTO items (id, status, data, public_path) VALUES (?, 1, ?, ?)",
      ).bind(
        ITEM_ID,
        JSON.stringify({title: "Stored item"}),
        "/i/check-stored/",
      ),
      env.FEED_DB.prepare(
        "INSERT INTO categories (id, name, slug) VALUES (?, ?, ?)",
      ).bind(CATEGORY_ID, "Check category", "check-category"),
      env.FEED_DB.prepare(
        "INSERT INTO series (id, kind, name, slug) VALUES (?, 'post', ?, ?)",
      ).bind(SERIES_ID, "Check series", "check-series"),
      env.FEED_DB.prepare(
        "INSERT INTO item_categories (item_id, category_id, position) " +
          "VALUES (?, ?, 0)",
      ).bind(ITEM_ID, CATEGORY_ID),
      env.FEED_DB.prepare(
        "INSERT INTO item_series (item_id, series_id, series_number) " +
          "VALUES (?, ?, ?)",
      ).bind(ITEM_ID, SERIES_ID, 2),
    ]);
    try {
      const {body, response} = await check({
        _microfeed: {seo: {description: "An explicit search description."}},
        content_html: "<p>Stored body.</p>",
        date_published_ms: Date.now() - 1000,
        id: ITEM_ID,
        title: "Stored item",
      });
      expect(response.status).toBe(200);
      expect(body).toEqual({findings: []});
    } finally {
      await env.FEED_DB.batch([
        env.FEED_DB.prepare(
          "DELETE FROM item_categories WHERE item_id = ?",
        ).bind(ITEM_ID),
        env.FEED_DB.prepare(
          "DELETE FROM item_series WHERE item_id = ?",
        ).bind(ITEM_ID),
        env.FEED_DB.prepare("DELETE FROM items WHERE id = ?").bind(ITEM_ID),
        env.FEED_DB.prepare(
          "DELETE FROM item_paths WHERE item_id = ?",
        ).bind(ITEM_ID),
        env.FEED_DB.prepare("DELETE FROM categories WHERE id = ?")
          .bind(CATEGORY_ID),
        env.FEED_DB.prepare("DELETE FROM series WHERE id = ?").bind(SERIES_ID),
      ]);
    }
  });

  it("does not create, update, or reserve anything", async () => {
    const [itemsBefore, pathsBefore] = await Promise.all([
      env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM items").first<{count: number}>(),
      env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM item_paths").first<{count: number}>(),
    ]);
    await check({
      content_html: '<p><a href="/i/never-reserved/">Link</a></p>',
      title: "Check only",
    });
    const [itemsAfter, pathsAfter] = await Promise.all([
      env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM items").first<{count: number}>(),
      env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM item_paths").first<{count: number}>(),
    ]);
    expect(itemsAfter?.count).toBe(itemsBefore?.count);
    expect(pathsAfter?.count).toBe(pathsBefore?.count);
  });
});
