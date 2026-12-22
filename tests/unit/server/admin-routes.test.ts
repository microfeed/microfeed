import {describe, expect, it} from "vitest";

import {
  adminFeedQuery,
  isExistingItemEditorPath,
  isPublicPageCandidateForDynamicAdminRoute,
} from "@/server/admin-routes";

describe("dynamic admin route collisions", () => {
  it("lets a one-segment public Page use the dynamic admin index route", () => {
    expect(isPublicPageCandidateForDynamicAdminRoute(
      "/about/",
      "about",
      "admin",
    )).toBe(true);
  });

  it.each([
    ["/admin/", "admin"],
    ["/about/pages/", "about"],
    ["/about", "about"],
  ])("does not treat %s as a public Page collision", (pathname, routePath) => {
    expect(isPublicPageCandidateForDynamicAdminRoute(
      pathname,
      routePath,
      "admin",
    )).toBe(false);
  });
});

describe("admin item routes", () => {
  it.each([
    "/admin/items/list",
    "/admin/items/list/",
    "/admin/items/new",
    "/admin/items/new/",
    "/admin/items/",
    "/admin/items/an-item/extra/",
    "/admin/settings/",
  ])("initializes shared admin context for %s", (pathname) => {
    expect(isExistingItemEditorPath(pathname)).toBe(false);
  });

  it.each([
    "/admin/items/123",
    "/admin/items/123/",
    "/admin/items/new-item/",
  ])("lets the existing item page load its own context for %s", (pathname) => {
    expect(isExistingItemEditorPath(pathname)).toBe(true);
  });
});

describe("admin feed queries", () => {
  it.each([
    "", "items/list/", "items/new/", "pages/", "site-files/", "tags/",
    "api/", "settings/", "channels/primary/", "webhooks/", "mcp/",
    "settings/code-editor/extra/", "feed/json/extra/",
  ])("does not request a default feed of item bodies for /studio/%s", (path) => {
    expect(adminFeedQuery(`/studio/${path}`, "studio").includeItems).toBe(false);
  });

  it("keeps the JSON feed paginated and the code preview limited to one item", () => {
    const json = adminFeedQuery("/studio/feed/json/", "studio");
    const preview = adminFeedQuery("/studio/settings/code-editor/", "studio");
    expect(json.includeItems).not.toBe(false);
    expect(json.limit).toBeUndefined();
    expect(preview).toEqual({...json, limit: 1});
    expect(adminFeedQuery("/studio/feed/json/").includeItems).toBe(false);
  });
});
