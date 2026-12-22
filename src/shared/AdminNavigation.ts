import {NAV_ITEMS, NAV_ITEMS_DICT} from "./Constants";
import {adminBasePath, adminUrl} from "./AdminPath";
import {ADMIN_API_PAGES} from "./AdminApiNavigation";
import {ADMIN_WEBHOOK_PAGES} from "./AdminWebhookNavigation";
import type {OnboardingResult} from "../types";

export type AdminNavItemId = typeof NAV_ITEMS[keyof typeof NAV_ITEMS];

export interface AdminNavigationItem {
  active: boolean;
  disabled: boolean;
  id: AdminNavItemId;
  name: string;
  url: string;
}

const NAVIGATION_PATHS: Array<[AdminNavItemId, string]> = [
  [NAV_ITEMS.ADMIN_HOME, ""],
  [NAV_ITEMS.EDIT_CHANNEL, "channels/primary"],
  [NAV_ITEMS.ALL_ITEMS, "items/list"],
  [NAV_ITEMS.PAGES, "pages"],
  [NAV_ITEMS.TAGS, "tags"],
  [NAV_ITEMS.SITE_FILES, "site-files"],
  [NAV_ITEMS.API, "api"],
  [NAV_ITEMS.MCP, "mcp"],
  [NAV_ITEMS.WEBHOOKS, "webhooks"],
  [NAV_ITEMS.SETTINGS, "settings"],
];

// Titles available before the destination HTML arrives.
const pageTitles = new Map<string, string>([
  ...NAVIGATION_PATHS.map(([id, path]) => [path, NAV_ITEMS_DICT[id].name] as const),
  ...ADMIN_API_PAGES.map(({path, name}) => [path, name] as const),
  ...ADMIN_WEBHOOK_PAGES.map(({path, name}) => [path, `Webhook ${name.toLowerCase()}`] as const),
  ["items/list", "All items"],
  ["items/new", "Add new item"],
  ["pages/new", "Add Page"],
  ["site-files", "Site Files"],
  ["site-files/new", "Add Site File"],
  ["account", "Account settings"],
  ["settings/themes", "Themes"],
  ["settings/code-editor", "Code editor"],
]);

export function adminNavigationTitle(pathname: string, adminPath: string) {
  const base = adminBasePath(adminPath);
  if (!pathname.startsWith(base)) return undefined;
  const path = pathname.slice(base.length).replace(/\/$/u, "");
  const title = pageTitles.get(path);
  if (title) return title;
  if (/^items\/[^/]+$/u.test(path)) return "Edit item";
  if (/^pages\/[^/]+$/u.test(path)) return "Edit Page";
  if (/^site-files\/[^/]+$/u.test(path)) return "Edit Site File";
  if (/^settings\/themes\/drafts\/[^/]+$/u.test(path)) return "Edit theme";
  return undefined;
}

export function getAdminNavigationItems(
  adminPath: string,
  activeNavItem: AdminNavItemId | null,
  onboardingResult: Pick<OnboardingResult, "requiredOk">,
): AdminNavigationItem[] {
  return NAVIGATION_PATHS.map(([id, path]) => ({
    active: id === activeNavItem,
    disabled: id !== NAV_ITEMS.ADMIN_HOME && !onboardingResult.requiredOk,
    id,
    name: NAV_ITEMS_DICT[id].name,
    url: adminUrl(path, adminPath),
  }));
}
