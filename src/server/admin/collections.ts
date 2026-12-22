import type {LoadedFeed} from "@/server/feed/feed";
import {listAdminItems} from "@/server/items/admin-list";
import {adminPageListing} from "@/server/pages/service";
import {listAdminSiteFileSummaries} from "@/server/site-files/service";
import {listTags} from "@/server/tags/service";
import {
  ADMIN_TAG_LIST_LIMIT,
  type InitialAdminCollection,
} from "@/shared/AdminCollections";
import {adminUrl} from "@/shared/AdminPath";
import type {AdminTiming} from "./timing";

// Reuse the page's session check. Only the item list needs to wait for the
// configured page size. Other lists can load alongside the shell.
export async function loadInitialAdminCollection(
  database: D1Database,
  request: Request,
  adminPath: string,
  feed: Promise<LoadedFeed>,
  timing: AdminTiming,
): Promise<InitialAdminCollection | undefined> {
  if (request.method !== "GET") return;
  const {pathname, origin} = new URL(request.url);
  try {
    switch (pathname) {
      case adminUrl("items/list", adminPath): {
        const {content} = await feed;
        const limit = content.settings?.webGlobalSettings?.itemsPerPage;
        return {items: await timing.measure("collection", () =>
          listAdminItems(database, request, {limit}))};
      }
      case adminUrl("pages", adminPath):
        return {pages: await timing.measure("collection", () => adminPageListing(database))};
      case adminUrl("site-files", adminPath):
        return {siteFiles: {items: await timing.measure("collection", () =>
          listAdminSiteFileSummaries(database))}};
      case adminUrl("tags", adminPath):
        return {tags: await timing.measure("collection", () =>
          listTags(database, origin, ADMIN_TAG_LIST_LIMIT))};
      default:
        return undefined;
    }
  } catch {
    // Keep the shell and the client's normal AJAX retry/error UI available.
    return undefined;
  }
}
