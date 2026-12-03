/**
 * Alternative text for media assets.
 *
 * The author writes one description per asset, and any item can override it
 * for that post. The rules here are pure and shared by the editor, the server,
 * and the renderer, so what the editor previews and what a reader's screen
 * reader announces cannot drift.
 */

/**
 * Long enough for a sentence that describes a photograph, short enough that a
 * screen-reader user is not read a paragraph where an image sits.
 */
export const MEDIA_ALT_TEXT_MAX_LENGTH = 280;

/** A language tag long enough for any real one, short enough to validate. */
export const MEDIA_ALT_TEXT_LANGUAGE_MAX_LENGTH = 35;

/** A BCP 47-shaped tag such as `en`, `en-GB`, or `pt-BR`. */
export const MEDIA_ALT_TEXT_LANGUAGE_PATTERN = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;

/** The stored values one asset carries, and the values one item may override. */
export interface StoredMediaAltText {
  altText: string | null;
  decorative: boolean;
}

/**
 * `known: false` means nobody has described this image, so rendering keeps its
 * existing fallback (the item title). That keeps the archive byte-for-byte
 * unchanged until the author confirms a description. A decorative image
 * resolves to `known: true` with an empty description, so it renders an empty
 * alt rather than the title.
 */
export type MediaAltTextResolution =
  | {known: false}
  | {known: true; altText: string};

/** What the item editor needs to show about one image. */
export interface ItemImageAltTextView {
  asset: {
    alt_text: string | null;
    decorative: boolean;
    /** The library record, so the editor can mark the asset decorative. */
    id: string;
  } | null;
  media_url: string | null;
  override: string | null;
}

export interface MediaAltTextSources {
  /** The library record for the image, or absent for an unmanaged URL. */
  asset?: StoredMediaAltText | null;
  /** A description written for one item only. */
  override?: string | null;
}

/** One space between words, no leading or trailing whitespace. */
export function normalizeMediaAltText(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

export function validateMediaAltText(value: string): string | null {
  const characters = Array.from(normalizeMediaAltText(value));
  if (characters.length > MEDIA_ALT_TEXT_MAX_LENGTH) {
    return `Keep image descriptions to ${MEDIA_ALT_TEXT_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

/**
 * The one precedence rule: an explicit description for this item wins, then the
 * asset's decorative marker (which renders no text at all), then the asset's own
 * description, then "nobody said".
 *
 * A decorative asset renders an empty `alt` rather than invented filler. An
 * item may still describe it, because that is the author deliberately making
 * the image meaningful in one post.
 */
export function resolveMediaAltText(
  input: MediaAltTextSources,
): MediaAltTextResolution {
  const override = normalizeMediaAltText(input.override ?? "");
  if (override) return {known: true, altText: override};
  if (!input.asset) return {known: false};
  if (input.asset.decorative) return {known: true, altText: ""};
  const assetAltText = normalizeMediaAltText(input.asset.altText ?? "");
  return assetAltText ? {known: true, altText: assetAltText} : {known: false};
}

/**
 * Keep a generated or pasted description inside the limit without cutting a
 * word in half. A model that overshoots still produces something the author can
 * edit and save, rather than an error that loses the draft.
 */
export function fitMediaAltText(value: string): string {
  const normalized = normalizeMediaAltText(value);
  const characters = Array.from(normalized);
  if (characters.length <= MEDIA_ALT_TEXT_MAX_LENGTH) return normalized;
  const clipped = characters.slice(0, MEDIA_ALT_TEXT_MAX_LENGTH).join("");
  const boundary = clipped.search(/\s\S*$/u);
  const base = boundary > MEDIA_ALT_TEXT_MAX_LENGTH / 2
    ? clipped.slice(0, boundary)
    : clipped;
  return base.replace(/[\s,;:–—-]+$/u, "");
}

/**
 * Hand the renderer a feed whose items carry the resolved description. The
 * public feed itself is never mutated: the served JSON keeps exactly the
 * fields it had before, and alt text stays a rendered-document concern.
 */
export function feedWithImageAltText<T extends {items?: unknown[]}>(
  feed: T,
  resolved: Map<string, MediaAltTextResolution>,
): T {
  if (!Array.isArray(feed.items) || resolved.size === 0) return feed;
  return {
    ...feed,
    items: feed.items.map((item) => {
      if (typeof item !== "object" || item === null) return item;
      const id = "id" in item ? String(item.id) : "";
      const resolution = resolved.get(id);
      if (!resolution?.known) return item;
      return {
        ...item,
        image_alt: resolution.altText,
        image_alt_specified: true,
      };
    }),
  };
}
