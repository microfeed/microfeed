import {adminUrl} from "@/shared/AdminPath";
import {STATUSES} from "@/shared/Constants";
import type {FeedQuery} from "@/server/feed/feed";

const RESERVED_ITEM_PATHS = new Set(["list", "new"]);

// The shell needs the channel and settings. Only these routes consume full
// items from the shared context. Existing item editors load their own item.
export function adminFeedQuery(
  pathname: string,
  adminPath = "admin",
): FeedQuery {
  const queryKwargs = {"status__!=": STATUSES.DELETED};
  if (pathname === adminUrl("feed/json", adminPath)) return {queryKwargs};
  if (pathname === adminUrl("settings/code-editor", adminPath)) {
    return {queryKwargs, limit: 1};
  }
  return {includeItems: false};
}

export function isPublicPageCandidateForDynamicAdminRoute(
  pathname: string,
  routeAdminPath: string | undefined,
  configuredAdminPath: string,
): boolean {
  return Boolean(
    routeAdminPath &&
      routeAdminPath !== configuredAdminPath &&
      pathname === `/${routeAdminPath}/`,
  );
}

export function isExistingItemEditorPath(
  pathname: string,
  adminPath = "admin",
): boolean {
  const escapedPath = adminPath.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const itemEditorPath = new RegExp(
    `^/${escapedPath}/items/([^/]+)/?$`,
    "u",
  );
  const itemId = itemEditorPath.exec(pathname)?.[1];
  return Boolean(itemId && !RESERVED_ITEM_PATHS.has(itemId));
}
