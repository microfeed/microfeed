import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {draftAltText} from "@/server/ai/alt-text";
import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {loadAiConnection} from "@/server/ai/settings";
import {jsonResponse} from "@/server/http";
import {mediaObjectKey} from "@/server/media/alt-text";
import {mediaLibraryEntryByObjectKey} from "@/server/media/library";
import {mediaBucket, mediaStorageUnavailableResponse} from "@/server/media/storage";
import {
  MEDIA_ALT_TEXT_LANGUAGE_MAX_LENGTH,
  MEDIA_ALT_TEXT_LANGUAGE_PATTERN,
} from "@/shared/MediaAltText";
import {MEDIA_LIBRARY_URL_MAX_LENGTH} from "@/shared/MediaLibrary";

const altTextRequestSchema = z.object({
  language: z.string().trim()
    .max(MEDIA_ALT_TEXT_LANGUAGE_MAX_LENGTH, "Use a language tag such as en or en-GB.")
    .refine(
      (value) => value === "" || MEDIA_ALT_TEXT_LANGUAGE_PATTERN.test(value),
      "Use a language tag such as en or en-GB.",
    )
    .optional(),
  media_url: z.string().min(1).max(MEDIA_LIBRARY_URL_MAX_LENGTH),
}).strict();

function requestError(message: string, status = 400): Response {
  return jsonResponse({error: message}, {status});
}

/**
 * Draft a description for one stored image and return it for the author to
 * edit. Nothing is saved here: the confirmed value goes through the media
 * library endpoint, so a draft that is discarded leaves no trace.
 */
export const draftAdminAltText: APIRoute = async ({request}) => {
  const parsed = altTextRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid alt text request.");
  }
  const objectKey = mediaObjectKey(parsed.data.media_url);
  const entry = objectKey
    ? await mediaLibraryEntryByObjectKey(env.FEED_DB, objectKey)
    : null;
  if (!entry) {
    return requestError(
      "Choose an image from the media library to draft a description.",
    );
  }
  if (entry.content_type && !entry.content_type.toLowerCase().startsWith("image/")) {
    return requestError("Only an image can be described.");
  }
  try {
    // Loaded first, so an unconfigured vision model is reported without reading
    // the file or sending anything to the service.
    const connection = await loadAiConnection(env, "altText");
    const bucket = mediaBucket(env);
    if (!bucket) return mediaStorageUnavailableResponse();
    const object = await bucket.get(entry.object_key);
    if (!object) {
      return requestError("The image file could not be read. Upload it again.");
    }
    const draft = await draftAltText(connection, {
      contentType: entry.content_type ?? "image/avif",
      imageBytes: await object.arrayBuffer(),
      language: parsed.data.language,
    });
    return jsonResponse(draft, {headers: {"cache-control": "no-store"}});
  } catch (error) {
    if (error instanceof AiRequestError) return requestError(error.message);
    if (error instanceof AiUnavailableError) {
      return requestError(error.message, 502);
    }
    throw error;
  }
};
