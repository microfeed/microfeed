import {env} from "cloudflare:workers";
import type {APIContext, MiddlewareHandler} from "astro";
import {beforeEach, describe, expect, it} from "vitest";

import {onRequest} from "@/middleware";
import {updateApiAccessSettings} from "@/server/api/api-keys";

const ORIGIN = "https://feed.example.com";
const middleware = onRequest as MiddlewareHandler;

/**
 * The fixed baseline contract, written out instead of imported from
 * `@/shared/SecurityHeaders`. The middleware and the shared module could
 * otherwise drop the same header together and leave these tests green.
 */
const CONTENT_POLICY =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'";
const CONTENT_POLICY_DEVELOPMENT =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https: 'unsafe-eval'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss: ws:; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'";
const CONTENT_POLICY_REPORT_ONLY =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; manifest-src 'self'";
const CONTENT_POLICY_REPORT_ONLY_DEVELOPMENT =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws:; frame-src 'self'; worker-src 'self' blob:; manifest-src 'self'";

const PERMISSIONS_POLICY =
  "accelerometer=(), autoplay=(self), camera=(), clipboard-write=(self), display-capture=(), encrypted-media=(self), fullscreen=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-create=(self), publickey-credentials-get=(self), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()";

function expectedHeaders(): Record<string, string> {
  // Astro's dev and test pipeline sets `import.meta.env.DEV`; production
  // builds set it false. Both answers are pinned here.
  const development = import.meta.env.DEV;
  return {
    "Content-Security-Policy": development
      ? CONTENT_POLICY_DEVELOPMENT
      : CONTENT_POLICY,
    "Content-Security-Policy-Report-Only": development
      ? CONTENT_POLICY_REPORT_ONLY_DEVELOPMENT
      : CONTENT_POLICY_REPORT_ONLY,
    "Permissions-Policy": PERMISSIONS_POLICY,
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
  };
}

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
  for (const [name, value] of Object.entries(expectedHeaders())) {
    expect(response.headers.get(name)).toBe(value);
  }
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

  it("adds the baseline set to a Worker-served media response", async () => {
    // Cloudflare serves build-time static assets without the Worker; the
    // `_headers` file covers those, and the unit test pins its contents. R2
    // media still travels through the Worker, so it is asserted here.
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
