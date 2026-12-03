import {env} from "cloudflare:workers";
import {beforeEach, describe, expect, it, vi} from "vitest";

// The edge-cache API does not exist in the Worker test runtime, so the one
// boundary that talks to it is replaced. The tests assert which tags a save
// invalidates, which is the behavior that keeps a published page fresh.
const {purgeCalls} = vi.hoisted(() => ({purgeCalls: [] as string[][]}));
vi.mock("@/server/cache/public-cache", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/server/cache/public-cache")
  >();
  return {
    ...actual,
    purgePublicCache: async (tags: Iterable<string>) => {
      purgeCalls.push([...tags]);
    },
  };
});

import {
  imageAltTextForItems,
  itemImageAltText,
  saveItemImageAltText,
  saveMediaLibraryAltText,
} from "@/server/media/alt-text";
import {feedWithImageAltText} from "@/shared/MediaAltText";
import {enrichThemeFeedWithImageAltText} from "@/server/themes/ThemeImageAltText";
import {
  getAdminItemImageAltText,
  saveAdminItemImageAltText,
} from "@/server/admin/item-handlers";
import {updateAdminMediaLibraryEntry} from "@/server/admin/media-library-handlers";
import {
  getMediaLibraryEntry,
  listMediaLibrary,
  MediaLibraryRequestError,
  mediaLibraryEntryByObjectKey,
  recordUploadedMedia,
} from "@/server/media/library";
import {PUBLIC_CACHE_TAGS} from "@/server/cache/public-cache";
import FeedCrudManager from "@/server/feed/FeedCrudManager";
import FeedDb from "@/server/feed/FeedDb";
import {createItem} from "@/server/items/service";
import Theme from "@/server/themes/Theme";
import {MEDIA_ALT_TEXT_MAX_LENGTH} from "@/shared/MediaAltText";

async function asset(objectKey = "production/images/cover.avif") {
  return recordUploadedMedia(env.FEED_DB, {
    content_type: "image/avif",
    filename: "cover.avif",
    object_key: objectKey,
    url: `/media/${objectKey}`,
  });
}

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM media_library").run();
  await env.FEED_DB.prepare("DELETE FROM item_image_alt_text").run();
});

describe("media library alt text", () => {
  it("keeps an existing asset readable while it has no description", async () => {
    const recorded = await asset();
    expect(recorded.alt_text).toBeNull();
    expect(recorded.decorative).toBe(false);

    const listed = (await listMediaLibrary(env.FEED_DB))[0]!;
    expect(listed.alt_text).toBeNull();
    expect(listed.decorative).toBe(false);
  });

  it("stores a confirmed description on the asset", async () => {
    const recorded = await asset();
    const saved = await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "  A red bicycle leaning on a brick wall ",
    });
    expect(saved).toMatchObject({
      alt_text: "A red bicycle leaning on a brick wall",
      decorative: false,
    });

    const reloaded = await getMediaLibraryEntry(env.FEED_DB, recorded.id);
    expect(reloaded?.alt_text).toBe("A red bicycle leaning on a brick wall");
  });

  it("clears the description when an asset is marked decorative", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const saved = await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      decorative: true,
    });
    expect(saved).toMatchObject({alt_text: null, decorative: true});
  });

  it("clears the decorative marker when a description is saved", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      decorative: true,
    });
    const saved = await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    expect(saved).toMatchObject({alt_text: "A red bicycle", decorative: false});
  });

  it("clears the description when it is emptied", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const saved = await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "   ",
    });
    expect(saved).toMatchObject({alt_text: null, decorative: false});
  });

  it("rejects a description beyond the limit without changing the asset", async () => {
    const recorded = await asset();
    await expect(saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "a".repeat(MEDIA_ALT_TEXT_MAX_LENGTH + 1),
    })).rejects.toBeInstanceOf(MediaLibraryRequestError);

    const reloaded = await getMediaLibraryEntry(env.FEED_DB, recorded.id);
    expect(reloaded?.alt_text).toBeNull();
  });

  it("reports a missing asset instead of writing a phantom row", async () => {
    expect(await saveMediaLibraryAltText(env.FEED_DB, "missing", {
      altText: "A red bicycle",
    })).toBeNull();
  });

  it("finds the asset for a public media URL", async () => {
    await asset();
    const found = await mediaLibraryEntryByObjectKey(
      env.FEED_DB,
      "production/images/cover.avif",
    );
    expect(found?.object_key).toBe("production/images/cover.avif");
  });
});

describe("item image alt text", () => {
  it("stores an override for one item only", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    await saveItemImageAltText(
      env.FEED_DB,
      "item0000001",
      "/media/production/images/cover.avif",
      "  My bicycle outside the cafe ",
    );

    const resolved = await imageAltTextForItems(env.FEED_DB, [
      {id: "item0000001", image: "production/images/cover.avif"},
      {id: "item0000002", image: "production/images/cover.avif"},
    ]);
    expect(resolved.get("item0000001")).toEqual({
      known: true,
      altText: "My bicycle outside the cafe",
    });
    expect(resolved.get("item0000002")).toEqual({
      known: true,
      altText: "A red bicycle",
    });
  });

  it("removes the override when it is cleared", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    await saveItemImageAltText(
      env.FEED_DB,
      "item0000001",
      "production/images/cover.avif",
      "My bicycle",
    );
    await saveItemImageAltText(
      env.FEED_DB,
      "item0000001",
      "production/images/cover.avif",
      "   ",
    );

    expect(await itemImageAltText(
      env.FEED_DB,
      "item0000001",
      "production/images/cover.avif",
    )).toBeNull();
    const resolved = await imageAltTextForItems(env.FEED_DB, [
      {id: "item0000001", image: "production/images/cover.avif"},
    ]);
    expect(resolved.get("item0000001")).toMatchObject({
      altText: "A red bicycle",
    });
  });

  it("marks a decorative asset so rendering emits an empty alt", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      decorative: true,
    });
    const resolved = await imageAltTextForItems(env.FEED_DB, [
      {id: "item0000001", image: "production/images/cover.avif"},
    ]);
    expect(resolved.get("item0000001")).toEqual({
      known: true,
      altText: "",
    });
  });

  it("leaves an undescribed image unresolved so the title fallback survives", async () => {
    await asset();
    const resolved = await imageAltTextForItems(env.FEED_DB, [
      {id: "item0000001", image: "production/images/cover.avif"},
    ]);
    expect(resolved.get("item0000001")).toEqual({known: false});
  });

  it("ignores images that are not managed media", async () => {
    const resolved = await imageAltTextForItems(env.FEED_DB, [
      {id: "item0000001", image: "https://example.com/photo.jpg"},
      {id: "item0000002"},
    ]);
    expect(resolved.size).toBe(0);
  });

  it("matches a full public URL to the stored object key", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    await saveItemImageAltText(
      env.FEED_DB,
      "item0000001",
      "/media/production/images/cover.avif",
      "My bicycle",
    );

    expect(await itemImageAltText(
      env.FEED_DB,
      "item0000001",
      "https://cdn.example.com/media/production/images/cover.avif",
    )).toBe("My bicycle");
  });

  it("rejects an override for an image outside managed media", async () => {
    await expect(saveItemImageAltText(
      env.FEED_DB,
      "item0000001",
      "https://example.com/photo.jpg",
      "Some text",
    )).rejects.toBeInstanceOf(MediaLibraryRequestError);
  });
});

describe("feedWithImageAltText", () => {
  it("adds the resolved description without mutating the public feed", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const feed = {
      items: [
        {id: "item0000001", image: "/media/production/images/cover.avif"},
        {id: "item0000002"},
      ],
      title: "A feed",
    };
    const resolved = await imageAltTextForItems(
      env.FEED_DB,
      feed.items,
    );
    const rendered = feedWithImageAltText(feed, resolved);

    expect(rendered.items[0]).toMatchObject({
      image_alt: "A red bicycle",
      image_alt_specified: true,
    });
    expect(rendered.items[1]).not.toHaveProperty("image_alt");
    expect(feed.items[0]).not.toHaveProperty("image_alt");
    expect(rendered.title).toBe("A feed");
  });
});

describe("media library alt text endpoint", () => {
  it("saves a confirmed description", async () => {
    const recorded = await asset();
    const response = await updateAdminMediaLibraryEntry({
      params: {entryId: recorded.id},
      request: new Request(
        `https://feed.example.com/admin/ajax/media-library/${recorded.id}`,
        {
          body: JSON.stringify({alt_text: "A red bicycle"}),
          headers: {"content-type": "application/json"},
          method: "PATCH",
        },
      ),
    } as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      alt_text: "A red bicycle",
      decorative: false,
    });
  });

  it("rejects unknown fields and an empty change", async () => {
    const recorded = await asset();
    for (const body of [{nope: true}, {}]) {
      const response = await updateAdminMediaLibraryEntry({
        params: {entryId: recorded.id},
        request: new Request("https://feed.example.com/admin/ajax/media-library/x", {
          body: JSON.stringify(body),
          headers: {"content-type": "application/json"},
          method: "PATCH",
        }),
      } as never);
      expect(response.status).toBe(400);
    }
  });

  it("reports a description beyond the limit", async () => {
    const recorded = await asset();
    const response = await updateAdminMediaLibraryEntry({
      params: {entryId: recorded.id},
      request: new Request("https://feed.example.com/admin/ajax/media-library/x", {
        body: JSON.stringify({
          alt_text: "a".repeat(MEDIA_ALT_TEXT_MAX_LENGTH + 1),
        }),
        headers: {"content-type": "application/json"},
        method: "PATCH",
      }),
    } as never);
    expect(response.status).toBe(400);
  });

  it("reports a missing entry", async () => {
    const response = await updateAdminMediaLibraryEntry({
      params: {entryId: "missing"},
      request: new Request("https://feed.example.com/admin/ajax/media-library/missing", {
        body: JSON.stringify({alt_text: "A red bicycle"}),
        headers: {"content-type": "application/json"},
        method: "PATCH",
      }),
    } as never);
    expect(response.status).toBe(404);
  });
});

describe("item image alt text endpoints", () => {
  function itemRequest(
    itemId: string,
    body?: unknown,
    method = "POST",
    query = "",
  ): Request {
    return new Request(
      `https://feed.example.com/admin/ajax/items/${itemId}/image-alt${query}`,
      {
        ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        headers: {"content-type": "application/json"},
        method,
      },
    );
  }

  it("returns the override and the asset description it falls back to", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const response = await getAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest(
        "item0000001",
        undefined,
        "GET",
        "?media_url=%2Fmedia%2Fproduction%2Fimages%2Fcover.avif",
      ),
    } as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      asset: {alt_text: "A red bicycle", decorative: false},
      override: null,
    });
  });

  it("saves an item override without changing the asset description", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const response = await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest("item0000001", {
        alt_text: "My bicycle outside the cafe",
        media_url: "/media/production/images/cover.avif",
      }),
    } as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      override: "My bicycle outside the cafe",
    });
    expect((await getMediaLibraryEntry(env.FEED_DB, recorded.id))?.alt_text)
      .toBe("A red bicycle");
  });

  it("clears the override", async () => {
    await asset();
    await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest("item0000001", {
        alt_text: "My bicycle",
        media_url: "/media/production/images/cover.avif",
      }),
    } as never);
    const response = await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest("item0000001", {
        alt_text: "",
        media_url: "/media/production/images/cover.avif",
      }),
    } as never);
    expect(await response.json()).toMatchObject({override: null});
  });

  it("rejects an image outside managed media and an invalid item id", async () => {
    const outside = await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest("item0000001", {
        alt_text: "Some text",
        media_url: "https://example.com/photo.jpg",
      }),
    } as never);
    expect(outside.status).toBe(400);

    const badItem = await saveAdminItemImageAltText({
      params: {itemId: "bad id!"},
      request: itemRequest("bad id!", {
        alt_text: "Some text",
        media_url: "/media/production/images/cover.avif",
      }),
    } as never);
    expect(badItem.status).toBe(400);
  });

  it("rejects unknown fields", async () => {
    const response = await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: itemRequest("item0000001", {
        media_url: "/media/production/images/cover.avif",
        nope: 1,
      }),
    } as never);
    expect(response.status).toBe(400);
  });
});

describe("rendering the description", () => {
  function itemFeed(item: Record<string, unknown>) {
    return {
      items: [{
        content_html: "<p>Body</p>",
        id: "item0000001",
        title: "A post",
        ...item,
      }],
      title: "A feed",
    };
  }

  it("renders the asset description on the item page", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle leaning on a brick wall",
    });
    const feed = itemFeed({image: "/media/production/images/cover.avif"});
    const theme = new Theme(
      await enrichThemeFeedWithImageAltText(env.FEED_DB, feed),
    );
    const html = theme.getWebItem(feed.items[0]!).html;
    expect(html).toContain('alt="A red bicycle leaning on a brick wall"');
    expect(html).not.toContain('alt="A post"');
  });

  it("renders an empty alt for a decorative image", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      decorative: true,
    });
    const feed = itemFeed({image: "/media/production/images/cover.avif"});
    const theme = new Theme(
      await enrichThemeFeedWithImageAltText(env.FEED_DB, feed),
    );
    const html = theme.getWebItem(feed.items[0]!).html;
    expect(html).toContain('alt=""');
  });

  it("keeps the title fallback for an undescribed image", async () => {
    await asset();
    const feed = itemFeed({image: "/media/production/images/cover.avif"});
    const theme = new Theme(
      await enrichThemeFeedWithImageAltText(env.FEED_DB, feed),
    );
    const html = theme.getWebItem(feed.items[0]!).html;
    expect(html).toContain('alt="A post"');
  });
});

describe("public cache invalidation", () => {
  it("purges the cached item pages after saving a description", async () => {
    const recorded = await asset();
    const response = await updateAdminMediaLibraryEntry({
      params: {entryId: recorded.id},
      request: new Request("https://feed.example.com/admin/ajax/media-library/x", {
        body: JSON.stringify({alt_text: "A red bicycle"}),
        headers: {"content-type": "application/json"},
        method: "PATCH",
      }),
    } as never);
    expect(response.status).toBe(200);
    expect(purgeCalls).toContainEqual([PUBLIC_CACHE_TAGS.PUBLIC]);
  });

  it("purges the public pages after changing a post's own description", async () => {
    await asset();
    const response = await saveAdminItemImageAltText({
      params: {itemId: "item0000001"},
      request: new Request(
        "https://feed.example.com/admin/ajax/items/item0000001/image-alt",
        {
          body: JSON.stringify({
            alt_text: "My bicycle",
            media_url: "/media/production/images/cover.avif",
          }),
          headers: {"content-type": "application/json"},
          method: "POST",
        },
      ),
    } as never);
    expect(response.status).toBe(200);
    expect(purgeCalls).toContainEqual([PUBLIC_CACHE_TAGS.PUBLIC]);
  });
});

describe("public contract", () => {
  it("keeps the resolved description out of the served feed JSON", async () => {
    const recorded = await asset();
    await saveMediaLibraryAltText(env.FEED_DB, recorded.id, {
      altText: "A red bicycle",
    });
    const request = new Request("https://feed.example.com/");
    const db = new FeedDb(env, request);
    const crud = new FeedCrudManager(await db.getContent(), db, request);
    const id = await createItem(crud, {
      image: "/media/production/images/cover.avif",
      status: "published",
      title: "A post",
    });
    const item = await db.getItemById(id);
    const publicFeed = await db.getPublicJsonData(
      {...crud.feedContent, items: [item]},
      true,
    );
    const publicItem = publicFeed.items?.[0] as Record<string, unknown>;
    expect(publicItem.image).toBe("/media/production/images/cover.avif");
    expect(publicItem).not.toHaveProperty("image_alt");
    expect(publicItem).not.toHaveProperty("image_alt_specified");
  });
});
