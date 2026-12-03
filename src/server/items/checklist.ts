import type {CategoryRecord} from "@/shared/Categories";
import {STATUSES} from "@/shared/Constants";
import type {
  ChecklistContext,
  ChecklistFinding,
  ChecklistItem,
  ChecklistOverrideRecord,
} from "@/shared/PrePublishChecklist";
import type {SeriesRecord} from "@/shared/Series";
import {PUBLIC_URLS} from "@/shared/StringUtils";
import {
  categoriesForItems,
  listCategories,
} from "@/server/categories/service";
import {
  getHouseStyle,
  listStyleExceptions,
} from "@/server/style/settings";
import {
  listSeries,
  seriesForItems,
} from "@/server/series/service";

/**
 * Paths that always resolve on a microfeed site and are not content records.
 * The checklist skips asset, media, API, and admin paths before it consults
 * this set, so a missing entry only under-reports.
 */
const STATIC_PUBLIC_PATHS = [
  "/",
  "/404/",
  "/humans.txt",
  "/json/",
  "/json/openapi.html",
  "/json/openapi.json",
  "/json/openapi.yaml",
  "/rss/",
  "/rss/stylesheet/",
  "/search/",
  "/search.json",
  "/.well-known/oauth-authorization-server/api/auth",
  "/robots.txt",
  "/llms.txt",
  "/sitemap.xml",
] as const;

const LIVE_ITEM_STATUSES: ReadonlySet<number> = new Set([
  STATUSES.PUBLISHED,
  STATUSES.UNLISTED,
]);

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** Maps the public API item input to the checklist's canonical contract. */
export function checklistItemFromApiInput(input: unknown): ChecklistItem {
  const item = recordValue(input) ?? {};
  const microfeed = recordValue(item._microfeed);
  const seo = recordValue(microfeed?.seo);
  const datePublished = typeof item.date_published === "string"
    ? Date.parse(item.date_published)
    : Number.NaN;
  const pubDateMs = typeof item.date_published_ms === "number"
    ? item.date_published_ms
    : datePublished;
  return {
    // The versioned item create/update contract cannot persist categories or
    // series, so the checklist evaluates what the API write path will store
    // rather than trusting undocumented loose keys.
    categories: [],
    content_html: typeof item.content_html === "string"
      ? item.content_html
      : "",
    ...(Number.isFinite(pubDateMs) ? {pub_date_ms: pubDateMs} : {}),
    ...(typeof seo?.description === "string"
      ? {seo_description: seo.description}
      : {}),
    ...(typeof microfeed?.slug === "string" ? {slug: microfeed.slug} : {}),
    title: typeof item.title === "string" ? item.title : "",
  };
}

/**
 * The API input cannot carry category or series assignments, but an existing
 * item may already have them. Read the stored assignments when the payload
 * identifies an item, so the endpoint reports the item's real state instead of
 * a guaranteed `missing-category`.
 */
export async function checklistItemForApiInput(
  database: D1Database,
  input: unknown,
): Promise<ChecklistItem> {
  const item = checklistItemFromApiInput(input);
  const id = recordValue(input)?.id;
  if (typeof id !== "string" || id.length === 0) return item;
  const [categories, series] = await Promise.all([
    categoriesForItems(database, [id]),
    seriesForItems(database, [id]),
  ]);
  const assignment = series.get(id);
  return {
    ...item,
    categories: (categories.get(id) ?? []).map((entry) => entry.id),
    ...(assignment
      ? {
          series_id: assignment.series.id,
          series_number: assignment.series_number,
        }
      : {}),
  };
}

function itemSlugFromPath(pathname: string): string | undefined {
  return pathname.startsWith("/i/") && pathname.endsWith("/")
    ? pathname.slice(3, -1)
    : undefined;
}

interface ContextOptions {
  categories?: readonly CategoryRecord[];
  itemId?: string;
  series?: readonly SeriesRecord[];
}

/**
 * Builds the data the pure rule engine cannot know on its own. Both the admin
 * editor and the public checklist endpoint call this, so a slug collision or a
 * broken internal link means the same thing in both contexts.
 */
export async function loadChecklistContext(
  database: D1Database,
  options: ContextOptions = {},
): Promise<ChecklistContext> {
  const [itemPaths, pagePaths, categories, series, siteFiles, style,
    styleExceptions] = await Promise.all([
      database.prepare(
        "SELECT ip.path, ip.item_id, i.status AS item_status " +
          "FROM item_paths ip LEFT JOIN items i ON i.id = ip.item_id",
      ).all<{
        item_id: string;
        item_status: number | null;
        path: string;
      }>(),
      database.prepare(
        "SELECT pp.slug, p.status AS page_status " +
          "FROM page_paths pp LEFT JOIN pages p ON p.id = pp.page_id",
      ).all<{page_status: number | null; slug: string}>(),
      options.categories ?? listCategories(database),
      options.series ?? listSeries(database),
      database.prepare(
        "SELECT filename FROM site_files WHERE enabled = 1",
      ).all<{filename: string}>(),
      getHouseStyle(database),
      options.itemId
        ? listStyleExceptions(database, options.itemId)
        : Promise.resolve([]),
    ]);

  const knownPaths = new Set<string>(STATIC_PUBLIC_PATHS);
  const knownItemSlugs = new Set<string>();
  for (const row of itemPaths.results) {
    const slug = itemSlugFromPath(row.path);
    if (slug && row.item_id !== options.itemId) knownItemSlugs.add(slug);
    // The current item's own routes resolve once this publish succeeds. Other
    // items must be live today; deleted and draft paths deliberately 404.
    if (
      row.item_id !== options.itemId &&
      !LIVE_ITEM_STATUSES.has(Number(row.item_status))
    ) {
      continue;
    }
    knownPaths.add(row.path);
    if (slug) {
      knownPaths.add(`${row.path}chapters.json`);
      knownPaths.add(`${row.path}json/`);
      knownPaths.add(`${row.path}rss/`);
    }
  }
  for (const row of pagePaths.results) {
    if (LIVE_ITEM_STATUSES.has(Number(row.page_status))) {
      knownPaths.add(`/${row.slug}/`);
    }
  }
  for (const category of categories) {
    knownPaths.add(PUBLIC_URLS.webCategory(category.slug, "/"));
  }
  for (const entry of series) {
    knownPaths.add(PUBLIC_URLS.webSeries(entry.kind, entry.slug, "/"));
  }
  for (const row of siteFiles.results) knownPaths.add(`/${row.filename}`);

  return {
    knownItemSlugs: [...knownItemSlugs],
    knownPaths: [...knownPaths],
    style,
    styleExceptions,
  };
}

export interface PublishOverrideInput {
  findings: ChecklistFinding[];
  itemId: string;
}

export async function recordPublishOverride(
  database: D1Database,
  input: PublishOverrideInput,
): Promise<{createdAtMs: number}> {
  const createdAtMs = Date.now();
  await database.prepare(
    "INSERT INTO item_publish_overrides (item_id, findings, created_at_ms) " +
      "VALUES (?, ?, ?)",
  ).bind(
    input.itemId,
    JSON.stringify(input.findings),
    createdAtMs,
  ).run();
  return {createdAtMs};
}

export async function listPublishOverrides(
  database: D1Database,
  itemId: string,
): Promise<ChecklistOverrideRecord[]> {
  const rows = await database.prepare(
    "SELECT item_id, findings, created_at_ms FROM item_publish_overrides " +
      "WHERE item_id = ? ORDER BY created_at_ms, id",
  ).bind(itemId).all<{
    created_at_ms: number;
    findings: string;
    item_id: string;
  }>();
  return rows.results.map((row) => ({
    createdAtMs: Number(row.created_at_ms),
    findings: JSON.parse(row.findings) as ChecklistFinding[],
    itemId: row.item_id,
  }));
}
