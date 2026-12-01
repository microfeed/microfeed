import {apiSyncQuerySchema, type apiSyncResponseSchema} from "@/shared/ApiSchemas";
import {CONTENT_SYNC_ERRORS, CONTENT_SYNC_PAGE_BYTES, CONTENT_SYNC_VERSION} from "@/shared/ContentSync";
import type {z} from "zod";

interface Clock {epoch: string; version: number}
interface Cursor {v: number; epoch: string; origin: string; after: number; through?: number}
interface StateRow extends Record<string, unknown> {
  entity_type: "item" | "tag"; entity_id: string; version: number; deleted: number;
  data: string | null; status: number | null; content_text: string | null;
  created_at: string | null; updated_at: string | null; pub_date: string | null;
  public_path: string | null; tag_ids: string; name: string | null;
  slug: string | null; description: string | null; tag_created_at: string | null;
  tag_updated_at: string | null;
}
export class ContentSyncError extends Error {
  constructor(public code: typeof CONTENT_SYNC_ERRORS[keyof typeof CONTENT_SYNC_ERRORS], message: string, public status: number) {super(message);}
}
const invalid = () => new ContentSyncError(CONTENT_SYNC_ERRORS.INVALID, "Invalid sync cursor or query.", 400);
const reset = () => new ContentSyncError(CONTENT_SYNC_ERRORS.RESET, "Sync history changed. Bootstrap a replacement content cache; keep the old cache until complete.", 409);

function decode(value: string): Cursor {
  try {
    const cursor = JSON.parse(atob(value.replaceAll("-", "+").replaceAll("_", "/"))) as Cursor;
    if (cursor.v !== 1 || !/^[a-f0-9]{32}$/u.test(cursor.epoch) || typeof cursor.origin !== "string" ||
      !Number.isSafeInteger(cursor.after) || cursor.after < 0 ||
      (cursor.through !== undefined && (!Number.isSafeInteger(cursor.through) || cursor.through < cursor.after))) throw invalid();
    return cursor;
  } catch {throw invalid();}
}
function encode(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

// The indexed candidate range is bounded before joins and size accounting.
// Sizing happens inside D1 so the Worker never buffers 100 maximum-size bodies.
export const SYNC_PAGE_SQL = `WITH candidates AS MATERIALIZED (
  SELECT entity_type, entity_id, version, deleted FROM content_sync_state
  WHERE version > ?1 AND version <= ?2 ORDER BY version LIMIT ?3
), sizes AS (
  SELECT s.*, row_number() OVER (ORDER BY s.version) AS position,
    sum(coalesce(length(CAST(i.data AS BLOB)), 0) + coalesce(length(CAST(i.content_text AS BLOB)), 0)
      + coalesce(length(CAST(t.description AS BLOB)), 0) + 1024) OVER (ORDER BY s.version) AS bytes
  FROM candidates s
  LEFT JOIN items i ON s.entity_type = 'item' AND s.deleted = 0 AND i.id = s.entity_id
  LEFT JOIN tags t ON s.entity_type = 'tag' AND s.deleted = 0 AND t.id = s.entity_id
)
SELECT s.entity_type, s.entity_id, s.version,
  (s.deleted OR (s.entity_type = 'item' AND (i.id IS NULL OR i.status = 3))
    OR (s.entity_type = 'tag' AND (t.id IS NULL OR t.deleted_at IS NOT NULL))) AS deleted,
  i.data, i.status, i.content_text, i.created_at, i.updated_at, i.pub_date, i.public_path,
  (SELECT json_group_array(m.tag_id) FROM item_tags m JOIN tags active ON active.id = m.tag_id
    WHERE s.entity_type = 'item' AND m.item_id = s.entity_id AND active.deleted_at IS NULL) AS tag_ids,
  t.name, t.slug, t.description, t.created_at AS tag_created_at, t.updated_at AS tag_updated_at
FROM sizes s
LEFT JOIN items i ON s.entity_type = 'item' AND s.deleted = 0 AND i.id = s.entity_id
LEFT JOIN tags t ON s.entity_type = 'tag' AND s.deleted = 0 AND t.id = s.entity_id
WHERE s.bytes <= ?4 OR s.position = 1 ORDER BY s.version`;

const CLOCK_SQL = "SELECT epoch, version FROM content_sync_clock WHERE id = 1";
const METADATA_FIELDS = ["guid", "image", "link", "language", "authorIdentities", "seo", "podcast", "mediaFile",
  "itunes:title", "itunes:block", "itunes:episodeType", "itunes:season", "itunes:episode", "itunes:explicit"];

function canonicalDate(value: string | null): string | null {
  if (!value) return null;
  const normalized = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/u.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function syncContent(database: D1Database, request: Request, input: unknown): Promise<z.infer<typeof apiSyncResponseSchema>> {
  const query = apiSyncQuerySchema.safeParse(input);
  if (!query.success) throw invalid();
  if (query.data.sync_version !== CONTENT_SYNC_VERSION) {
    throw new ContentSyncError(CONTENT_SYNC_ERRORS.UPGRADE, "Unsupported sync version. Preserve the local cache and upgrade the client.", 426);
  }
  const origin = new URL(request.url).origin;
  const saved = query.data.cursor ? decode(query.data.cursor) : undefined;
  const clock = await database.prepare(CLOCK_SQL).first<Clock>();
  if (!clock) throw reset();
  if (saved && (saved.origin !== origin || saved.epoch !== clock.epoch || saved.after > clock.version || (saved.through ?? 0) > clock.version)) throw reset();
  const after = saved?.after ?? 0;
  const through = saved?.through ?? clock.version;
  // A batch is one consistent transaction: versions, bodies and memberships agree.
  const [checkedClock, page] = await database.batch<Record<string, unknown>>([
    database.prepare(CLOCK_SQL),
    database.prepare(SYNC_PAGE_SQL).bind(after, through, query.data.limit, CONTENT_SYNC_PAGE_BYTES),
  ]);
  if (!page || checkedClock?.results[0]?.epoch !== clock.epoch) throw reset();
  const rows = page.results as StateRow[];
  const result: z.infer<typeof apiSyncResponseSchema> = {
    sync_version: 1, items: [], tags: [], deleted_items: [], deleted_tags: [], cursor: "", has_more: false,
  };
  for (const row of rows) {
    if (row.deleted) {
      (row.entity_type === "item" ? result.deleted_items : result.deleted_tags).push(row.entity_id);
    } else if (row.entity_type === "item") {
      const data = JSON.parse(row.data ?? "{}") as Record<string, unknown>;
      result.items.push({
        id: row.entity_id, version: row.version,
        status: row.status === 1 ? "published" : row.status === 4 ? "unlisted" : "unpublished",
        title: String(data.title ?? ""), content_html: String(data.description ?? ""), content_text: row.content_text ?? "",
        date_created: canonicalDate(row.created_at), date_modified: canonicalDate(row.updated_at), date_published: canonicalDate(row.pub_date),
        web_url: new URL(row.public_path ?? `/i/${row.entity_id}/`, origin).href,
        tag_ids: JSON.parse(row.tag_ids) as string[],
        metadata: Object.fromEntries(METADATA_FIELDS.filter(key => data[key] !== undefined).map(key => [key, data[key]])),
      });
    } else {
      result.tags.push({id: row.entity_id, version: row.version, name: row.name ?? "", slug: row.slug ?? "",
        description: row.description ?? "", date_created: canonicalDate(row.tag_created_at), date_modified: canonicalDate(row.tag_updated_at)});
    }
  }
  const last = rows.at(-1)?.version ?? through;
  // A full or byte-limited page may need a cheap empty terminal page. No COUNT.
  result.has_more = rows.length > 0 && last < through;
  result.cursor = encode({v: 1, epoch: clock.epoch, origin, after: result.has_more ? last : through,
    ...(result.has_more ? {through} : {})});
  return result;
}
