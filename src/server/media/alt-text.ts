import {managedMediaObjectKey} from "@/server/media/deletions";
import {
  MediaLibraryRequestError,
  getMediaLibraryEntry,
} from "@/server/media/library";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";
import {
  normalizeMediaAltText,
  resolveMediaAltText,
  validateMediaAltText,
  type MediaAltTextResolution,
} from "@/shared/MediaAltText";
import {ITEM_ID_PATTERN} from "@/shared/StringUtils";

export interface MediaAltTextChange {
  /** Omit to keep the saved description; empty clears it. */
  altText?: string | null;
  /** Omit to keep the current marker. True also clears the description. */
  decorative?: boolean;
}

/**
 * Save the description an asset carries into every post that reuses it.
 *
 * A decorative image has no description: marking it decorative clears one, and
 * saving a description clears the marker, so the two stored values can never
 * describe the same image in conflicting ways. Returns null for an unknown id
 * instead of creating a row nothing owns.
 */
export async function saveMediaLibraryAltText(
  database: D1Database,
  id: string,
  change: MediaAltTextChange,
): Promise<MediaLibraryRecord | null> {
  const existing = await getMediaLibraryEntry(database, id);
  if (!existing) return null;

  const requestedAltText = change.altText === undefined
    ? existing.alt_text
    : normalizeMediaAltText(change.altText ?? "");
  const altTextError = validateMediaAltText(requestedAltText ?? "");
  if (altTextError) throw new MediaLibraryRequestError(altTextError);

  const decorative = change.decorative ?? existing.decorative;
  // An explicit description is a deliberate choice for this image, so it wins
  // over a marker saved earlier rather than being silently dropped on render.
  const markedDecorative = Boolean(change.decorative) || (
    decorative && !requestedAltText
  );
  const storedAltText = markedDecorative || !requestedAltText
    ? null
    : requestedAltText;

  await database.prepare(
    "UPDATE media_library SET alt_text = ?, decorative = ? WHERE id = ?",
  ).bind(storedAltText, markedDecorative ? 1 : 0, id).run();

  return {
    ...existing,
    alt_text: storedAltText,
    decorative: markedDecorative,
  };
}

/**
 * The object key a media value names, or null when it is not managed media.
 * A full public URL is reduced to its path first, so the same image resolves
 * whether the item stores an object key, a relative URL, or an absolute one.
 */
export function mediaObjectKey(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let candidate = value.trim();
  if (/^[a-z][a-z\d+.-]*:\/\//iu.test(candidate)) {
    try {
      candidate = new URL(candidate).pathname;
    } catch {
      return null;
    }
  }
  return managedMediaObjectKey(candidate);
}

/** One item's description for one image, or null when it has no override. */
export async function itemImageAltText(
  database: D1Database,
  itemId: string,
  mediaValue: unknown,
): Promise<string | null> {
  const objectKey = mediaObjectKey(mediaValue);
  if (!objectKey) return null;
  const row = await database.prepare(
    `SELECT alt_text FROM item_image_alt_text
     WHERE item_id = ? AND media_url = ? LIMIT 1`,
  ).bind(itemId, objectKey).first<{alt_text: string}>();
  return row ? String(row.alt_text) : null;
}

/**
 * Save or clear one item's description for one image. Only managed media can be
 * described, because the row is keyed by the object key that also names the
 * library asset. Clearing deletes the row, so an item falls back to the asset.
 */
export async function saveItemImageAltText(
  database: D1Database,
  itemId: string,
  mediaValue: unknown,
  altText: string | null,
): Promise<void> {
  if (!ITEM_ID_PATTERN.test(itemId)) {
    throw new MediaLibraryRequestError("Invalid item id.");
  }
  const objectKey = mediaObjectKey(mediaValue);
  if (!objectKey) {
    throw new MediaLibraryRequestError(
      "Only an image from the media library can have its own description.",
    );
  }
  const normalized = normalizeMediaAltText(altText ?? "");
  const altTextError = validateMediaAltText(normalized);
  if (altTextError) throw new MediaLibraryRequestError(altTextError);
  if (!normalized) {
    await database.prepare(
      "DELETE FROM item_image_alt_text WHERE item_id = ? AND media_url = ?",
    ).bind(itemId, objectKey).run();
    return;
  }
  await database.prepare(`
    INSERT INTO item_image_alt_text (item_id, media_url, alt_text, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (item_id, media_url) DO UPDATE SET
      alt_text = excluded.alt_text,
      updated_at = CURRENT_TIMESTAMP
  `).bind(itemId, objectKey, normalized).run();
}

function chunks<T>(values: readonly T[], size = 50): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    groups.push(values.slice(index, index + size));
  }
  return groups;
}

/**
 * Resolve the description a theme should render for each item's image.
 *
 * Items whose image is not managed media, or that nobody has described, are
 * absent from the map so rendering keeps its existing title fallback. This is
 * the one place the precedence rule meets the database; the rule itself is the
 * pure shared function.
 */
export async function imageAltTextForItems(
  database: D1Database,
  items: ReadonlyArray<unknown>,
): Promise<Map<string, MediaAltTextResolution>> {
  const keysByItem = new Map<string, string>();
  for (const value of items) {
    if (typeof value !== "object" || value === null) continue;
    const item = value as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const objectKey = mediaObjectKey(item.image);
    if (id && objectKey) keysByItem.set(id, objectKey);
  }
  const resolved = new Map<string, MediaAltTextResolution>();
  if (keysByItem.size === 0) return resolved;

  const itemIds = [...keysByItem.keys()];
  const objectKeys = [...new Set(keysByItem.values())];
  const assets = new Map<string, {altText: string | null; decorative: boolean}>();
  for (const group of chunks(objectKeys)) {
    const result = await database.prepare(
      `SELECT object_key, alt_text, decorative FROM media_library
       WHERE object_key IN (${group.map(() => "?").join(", ")})`,
    ).bind(...group).all<{
      alt_text: string | null;
      decorative: number | null;
      object_key: string;
    }>();
    for (const row of result.results) {
      assets.set(String(row.object_key), {
        altText: row.alt_text === null ? null : String(row.alt_text),
        decorative: Number(row.decorative ?? 0) === 1,
      });
    }
  }

  const overrides = new Map<string, string>();
  for (const group of chunks(itemIds)) {
    const result = await database.prepare(
      `SELECT item_id, media_url, alt_text FROM item_image_alt_text
       WHERE item_id IN (${group.map(() => "?").join(", ")})`,
    ).bind(...group).all<{
      alt_text: string;
      item_id: string;
      media_url: string;
    }>();
    for (const row of result.results) {
      const objectKey = keysByItem.get(String(row.item_id));
      if (objectKey === String(row.media_url)) {
        overrides.set(String(row.item_id), String(row.alt_text));
      }
    }
  }

  for (const [id, objectKey] of keysByItem) {
    resolved.set(id, resolveMediaAltText({
      asset: assets.get(objectKey) ?? null,
      override: overrides.get(id) ?? null,
    }));
  }
  return resolved;
}
