import {handle} from "@astrojs/cloudflare/handler";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {PROBE_PATHS} from "@/server/probe-requests";
import {validatePageSlug} from "@/shared/Pages";
import {validateSiteFilename} from "@/shared/SiteFiles";
import worker from "@/worker";

vi.mock("@astrojs/cloudflare/handler", () => ({handle: vi.fn()}));

const context = {} as ExecutionContext;
const env = {MICROFEED_ADMIN_PATH: "studio"} as Env;

function incomingRequest(path: string, method = "GET") {
  return new Request(`https://feed.example${path}`, {method}) as
    Parameters<typeof worker.fetch>[0];
}

describe("Worker request routing", () => {
  beforeEach(() => {
    vi.mocked(handle).mockReset();
  });

  it("keeps all publishable Page and Site File names out of the probe list", () => {
    for (const path of PROBE_PATHS) {
      expect(validatePageSlug(path), path).toBeDefined();
      expect(validateSiteFilename(path), path).toBeDefined();
    }
  });

  it.each([
    ["GET", "/wp-login.php?redirect_to=/"],
    ["POST", "/xmlrpc.php"],
    ["GET", "/wp-admin/install.php"],
    ["HEAD", "/.env"],
    ["GET", "/.env.production/"],
    ["GET", "/.git/HEAD"],
    ["GET", "/.git/config"],
  ])("returns an empty, uncached 404 before Astro for %s %s", async (method, path) => {
    const request = incomingRequest(path, method);
    const response = await worker.fetch(request, env, context);

    expect(handle).not.toHaveBeenCalled();
    expect(response.status).toBe(404);
    expect(response.body).toBeNull();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
  });

  it.each([
    "/wp-admin/",
    "/studio/login/",
    "/i/wp-login/",
    "/tags/wordpress/",
    "/wp-config.php.txt",
    "/config.json",
    "/.well-known/microfeed.json",
    "/api/v1/items/wp-login.php/",
    "/media/archive/.git/config",
    "/media-upload/.env",
    "/assets/wp-login.php",
    "/search/?q=/.env",
    "/ordinary-missing-page/",
    "/unlisted.php",
  ])("leaves %s to normal routing, including themed 404s", async (path) => {
    const request = incomingRequest(path);
    const rendered = new Response("Rendered by Astro");
    vi.mocked(handle).mockResolvedValue(rendered);

    expect(await worker.fetch(request, env, context)).toBe(rendered);
    expect(handle).toHaveBeenCalledWith(request, env, context);
  });

  it("preserves the entire custom dashboard path even when it overlaps a probe", async () => {
    const request = incomingRequest("/wp-admin/install.php");
    const customEnv = {...env, MICROFEED_ADMIN_PATH: "wp-admin"};
    const protectedResponse = new Response(null, {status: 403});
    vi.mocked(handle).mockResolvedValue(protectedResponse);

    expect(await worker.fetch(request, customEnv, context)).toBe(protectedResponse);
    expect(handle).toHaveBeenCalledWith(request, customEnv, context);
  });
});
