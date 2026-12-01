import {env} from "cloudflare:workers";
import type {APIContext, MiddlewareHandler} from "astro";
import {beforeEach, describe, expect, it} from "vitest";

import {onRequest} from "@/middleware";
import {updateApiAccessSettings} from "@/server/api/api-keys";
import {securityHeaders} from "@/shared/SecurityHeaders";

const ORIGIN = "https://feed.example.com";
const middleware = onRequest as MiddlewareHandler;

function context(pathname: string, init?: RequestInit): APIContext {
  const request = new Request(`${ORIGIN}${pathname}`, init);
  return {
    locals: {},
    params: {},
    request,
    url: new URL(request.url),
  } as unknown as APIContext;
}

async function respondThroughMiddleware(
  pathname: string,
  response: Response,
  init?: RequestInit,
): Promise<Response> {
  const result = await middleware(
    context(pathname, init),
    () => Promise.resolve(response),
  );
  if (!(result instanceof Response)) throw new Error("Expected a response.");
  return result;
}

function expectBaselineHeaders(response: Response): void {
  // Match the exact set the middleware builds for this environment, so a
  // dropped or inverted `development` signal fails here as well as in the
  // policy unit tests.
  for (const [name, value] of securityHeaders({
    development: import.meta.env.DEV,
  })) {
    expect(response.headers.get(name)).toBe(value);
  }
  expect(response.headers.get("content-security-policy"))
    .toContain("object-src 'none'");
}

beforeEach(async () => {
  await updateApiAccessSettings(env.FEED_DB, {
    enabled: true,
    publicDocsEnabled: true,
  });
});

describe("middleware security headers", () => {
  it("adds the baseline set to a public page response", async () => {
    const response = await respondThroughMiddleware(
      "/",
      new Response("<!doctype html><html><body>feed</body></html>", {
        headers: {"content-type": "text/html; charset=utf-8"},
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("feed");
    expectBaselineHeaders(response);
  });

  it("adds the baseline set to an admin page response", async () => {
    const response = await respondThroughMiddleware(
      "/admin/",
      new Response("<!doctype html><html><body>dashboard</body></html>", {
        headers: {"content-type": "text/html; charset=utf-8"},
      }),
    );

    // Built-in authentication locks an owner-less dashboard before the route
    // runs; the locked page is still an admin response.
    expect(await response.text()).toContain("Admin dashboard locked");
    expectBaselineHeaders(response);
  });

  it("adds the baseline set to an API response", async () => {
    const response = await respondThroughMiddleware(
      "/api/v1/",
      new Response("<!doctype html><html><body>API reference</body></html>", {
        headers: {"content-type": "text/html; charset=utf-8"},
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.has("deprecation")).toBe(false);
    expect(await response.text()).toContain("API reference");
    expectBaselineHeaders(response);
  });

  it("adds the baseline set to a static file response", async () => {
    const response = await respondThroughMiddleware(
      "/media/episode.mp3",
      new Response("audio", {
        headers: {"content-type": "audio/mpeg"},
      }),
    );

    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect((await response.arrayBuffer()).byteLength).toBe(5);
    expectBaselineHeaders(response);
  });

  it("adds the baseline set to redirects, errors, and API denials", async () => {
    const redirect = await respondThroughMiddleware("/about", new Response(
      "moved",
      {headers: {location: `${ORIGIN}/about/`}, status: 308},
    ));
    expect(redirect.status).toBe(308);
    expectBaselineHeaders(redirect);

    const notFound = await respondThroughMiddleware(
      "/missing-page/",
      new Response("Not Found", {status: 404}),
    );
    expect(notFound.status).toBe(404);
    expectBaselineHeaders(notFound);

    await updateApiAccessSettings(env.FEED_DB, {
      enabled: false,
      publicDocsEnabled: false,
    });
    const deniedApi = await respondThroughMiddleware(
      "/api/v1/",
      new Response("should not be reached"),
    );
    expect(deniedApi.status).toBe(404);
    expectBaselineHeaders(deniedApi);
  });
});
