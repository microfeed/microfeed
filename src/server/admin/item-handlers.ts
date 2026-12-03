import {cache, env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {PUBLIC_CACHE_TAGS, purgePublicCache} from "@/server/cache/public-cache";
import {normalizeAdminItemListLimit} from "@/shared/AdminCollections";
import {
  MEDIA_ALT_TEXT_MAX_LENGTH,
  type ItemImageAltTextView,
} from "@/shared/MediaAltText";
import {ITEM_ID_PATTERN} from "@/shared/StringUtils";
import {jsonResponse} from "@/server/http";
import {
  itemImageAltText,
  mediaObjectKey,
  saveItemImageAltText,
} from "@/server/media/alt-text";
import {
  MediaLibraryRequestError,
  mediaLibraryEntryByObjectKey,
} from "@/server/media/library";
import {MEDIA_LIBRARY_URL_MAX_LENGTH} from "@/shared/MediaLibrary";
import {listAdminItems} from "@/server/items/admin-list";
import FeedDb from "@/server/feed/FeedDb";

export const listAdminItemSummaries: APIRoute = async ({request}) => {
  const url = new URL(request.url);
  return jsonResponse(
    await listAdminItems(env.FEED_DB, request, {
      limit: normalizeAdminItemListLimit(url.searchParams.get("limit")),
    }),
    {headers: {"cache-control": "private, no-store"}},
  );
};

export const getAdminItem: APIRoute = async ({params, request}) => {
  const item = params.itemId
    ? await new FeedDb(env, request, cache).getItemById(params.itemId)
    : null;
  return item
    ? jsonResponse({
        content_html: String(item.description ?? ""),
        id: String(item.id ?? params.itemId),
        status: item.status,
        title: String(item.title ?? ""),
      }, {headers: {"cache-control": "private, no-store"}})
    : jsonResponse(
        {error: "Item not found."},
        {headers: {"cache-control": "private, no-store"}, status: 404},
      );
};

const itemAltTextBodySchema = z.object({
  alt_text: z.string().max(MEDIA_ALT_TEXT_MAX_LENGTH),
  media_url: z.string().min(1).max(MEDIA_LIBRARY_URL_MAX_LENGTH),
}).strict();

/**
 * Everything the editor needs to describe one item's image: the override this
 * item already has, and the library description it falls back to. Reading both
 * makes the precedence visible instead of leaving the author to guess which
 * value a post is actually rendering.
 */
async function itemImageAltView(
  itemId: string,
  mediaValue: string,
): Promise<ItemImageAltTextView> {
  const objectKey = mediaObjectKey(mediaValue);
  if (!objectKey) {
    return {asset: null, media_url: null, override: null};
  }
  const [override, entry] = await Promise.all([
    itemImageAltText(env.FEED_DB, itemId, objectKey),
    mediaLibraryEntryByObjectKey(env.FEED_DB, objectKey),
  ]);
  return {
    asset: entry
      ? {alt_text: entry.alt_text, decorative: entry.decorative, id: entry.id}
      : null,
    media_url: objectKey,
    override,
  };
}

/** The item's own description and the asset description behind it. */
export const getAdminItemImageAltText: APIRoute = async ({params, request}) => {
  const itemId = params.itemId ?? "";
  if (!ITEM_ID_PATTERN.test(itemId)) {
    return jsonResponse({error: "Invalid item id."}, {status: 400});
  }
  const mediaUrl = new URL(request.url).searchParams.get("media_url") ?? "";
  return jsonResponse(
    await itemImageAltView(itemId, mediaUrl),
    {headers: {"cache-control": "private, no-store"}},
  );
};

/**
 * Save one item's description for one image, without touching the description
 * every other post sees. An empty value removes the override.
 */
export const saveAdminItemImageAltText: APIRoute = async ({
  params,
  request,
}) => {
  const itemId = params.itemId ?? "";
  if (!ITEM_ID_PATTERN.test(itemId)) {
    return jsonResponse({error: "Invalid item id."}, {status: 400});
  }
  const parsed = itemAltTextBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return jsonResponse({error: "Invalid alt text update."}, {status: 400});
  }
  try {
    await saveItemImageAltText(
      env.FEED_DB,
      itemId,
      parsed.data.media_url,
      parsed.data.alt_text,
    );
  } catch (error) {
    if (error instanceof MediaLibraryRequestError) {
      return jsonResponse({error: error.message}, {status: 400});
    }
    throw error;
  }
  // The item page and every listing that can include the item are separate
  // cache entries, so the public set is what makes the change visible.
  await purgePublicCache([PUBLIC_CACHE_TAGS.PUBLIC], cache);
  return jsonResponse(
    await itemImageAltView(itemId, parsed.data.media_url),
    {headers: {"cache-control": "private, no-store"}},
  );
};
