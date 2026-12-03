import {cache, env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {
  PUBLIC_CACHE_TAGS,
  purgePublicCache,
} from "@/server/cache/public-cache";
import {jsonResponse} from "@/server/http";
import {saveMediaLibraryAltText} from "@/server/media/alt-text";
import {
  deleteMediaLibraryEntry,
  getMediaLibraryEntry,
  listMediaLibrary,
  MediaLibraryRequestError,
} from "@/server/media/library";
import {MEDIA_ALT_TEXT_MAX_LENGTH} from "@/shared/MediaAltText";
import {mediaBucket} from "@/server/media/storage";
import {managedMediaObjectKey} from "@/server/media/deletions";

export const listAdminMediaLibrary: APIRoute = async () =>
  jsonResponse({items: await listMediaLibrary(env.FEED_DB)});

export const getAdminMediaLibraryEntry: APIRoute = async ({params}) => {
  const entry = params.entryId
    ? await getMediaLibraryEntry(env.FEED_DB, params.entryId)
    : null;
  return entry
    ? jsonResponse(entry)
    : jsonResponse({error: "Media library entry not found."}, {status: 404});
};

/**
 * Deletes a media library entry and its underlying R2 object. The R2 deletion
 * is best-effort: the library record is removed first so the Admin grid stops
 * showing the entry even if the object deletion is retried later.
 */
export const deleteAdminMediaLibraryEntry: APIRoute = async ({params}) => {
  if (!params.entryId) {
    return jsonResponse({error: "Invalid media library entry."}, {status: 400});
  }
  const entry = await deleteMediaLibraryEntry(env.FEED_DB, params.entryId);
  if (!entry) {
    return jsonResponse({error: "Media library entry not found."}, {status: 404});
  }
  const bucket = mediaBucket(env);
  const objectKey = managedMediaObjectKey(entry.url);
  if (bucket && objectKey) {
    await bucket.delete(objectKey).catch((error: unknown) => {
      console.error(JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        message: "Best-effort R2 deletion for a media library entry failed",
        objectKey,
      }));
    });
  }
  return jsonResponse({});
};

const altTextBodySchema = z.object({
  alt_text: z.string().max(MEDIA_ALT_TEXT_MAX_LENGTH).optional(),
  decorative: z.boolean().optional(),
}).strict().refine(
  (body) => body.alt_text !== undefined || body.decorative !== undefined,
  {message: "Nothing to update."},
);

/**
 * Save the description an asset carries wherever it is reused. The body names
 * only what changed, so an older tab cannot erase a value it never loaded.
 */
export const updateAdminMediaLibraryEntry: APIRoute = async ({
  params,
  request,
}) => {
  const parsed = altTextBodySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success || !params.entryId) {
    return jsonResponse({error: "Invalid media update."}, {status: 400});
  }
  try {
    const updated = await saveMediaLibraryAltText(
      env.FEED_DB,
      params.entryId,
      {
        ...(parsed.data.alt_text === undefined
          ? {}
          : {altText: parsed.data.alt_text}),
        ...(parsed.data.decorative === undefined
          ? {}
          : {decorative: parsed.data.decorative}),
      },
    );
    if (!updated) {
      return jsonResponse({error: "Media library entry not found."}, {status: 404});
    }
    // The description renders on every page that shows the asset: item pages,
    // feed lists, category and series landings, and search. Those pages carry
    // different cache tags, so only the public set covers them all. Saving a
    // description is rare enough that the wider purge costs nothing worth
    // risking a page that keeps showing the old text.
    await purgePublicCache([PUBLIC_CACHE_TAGS.PUBLIC], cache);
    return jsonResponse(updated, {headers: {"cache-control": "private, no-store"}});
  } catch (error) {
    if (error instanceof MediaLibraryRequestError) {
      return jsonResponse({error: error.message}, {status: 400});
    }
    throw error;
  }
};
