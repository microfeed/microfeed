import {env} from "cloudflare:workers";
import type {APIContext} from "astro";
import {beforeEach, describe, expect, it} from "vitest";
import {onRequest} from "@/middleware";
import {applyAdminSecurityHeaders} from "@/server/auth/security-headers";
import {ALL as authRoute} from "@/pages/api/auth/[...all]";

const ORIGIN = "https://security.example.com";
const request = (path: string, init?: RequestInit) => new Request(new URL(path, ORIGIN), init);
async function middleware(req: Request) {
  const context = {request: req, url: new URL(req.url), params: {}, locals: {}} as APIContext;
  return await onRequest(context, async () => new Response("Login page", {headers: {"content-type": "text/html"}})) as Response;
}
function expectProtection(response: Response) {
  expect(response.headers.get("x-frame-options")).toBe("DENY");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("permissions-policy")).toContain("camera=()");
  const policy = response.headers.get("content-security-policy") ?? "";
  for (const directive of ["frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'", "form-action 'self'"]) expect(policy).toContain(directive);
}

beforeEach(async () => {
  await env.FEED_DB.prepare("DELETE FROM auth_user").run();
  const now = new Date().toISOString();
  await env.FEED_DB.prepare("INSERT INTO auth_user (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES ('header-owner', 'Owner', 'owner@example.com', 1, ?, ?, 'admin')").bind(now, now).run();
});

describe("admin browser security headers", () => {
  it("keeps authentication locked and resource tables empty before administrator setup", async () => {
    await env.FEED_DB.prepare("DELETE FROM auth_user").run();
    await env.FEED_DB.prepare("DELETE FROM oauth_resource").run();
    const req = request("/api/auth/get-session");
    const context = {request: req, url: new URL(req.url), params: {}, locals: {}} as APIContext;
    const response = await onRequest(context, async () => authRoute(context)) as Response;
    expect(response.status).toBe(403);
    expectProtection(response);
    expect(await env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM oauth_resource").first()).toEqual({count: 0});
    const dashboard = await middleware(request("/admin/"));
    expect(dashboard.status).toBe(403);
    expectProtection(dashboard);
    expect(await env.FEED_DB.prepare("SELECT COUNT(*) AS count FROM oauth_resource").first()).toEqual({count: 0});
  });

  it("protects login, anonymous redirects, AJAX denials, CSRF denials, and OAuth preflight", async () => {
    const cases: [Request, number][] = [
      [request("/admin/login/"), 200],
      [request("/admin/"), 302],
      [request("/admin/ajax/items/"), 401],
      [request("/api/auth/sign-in/email", {method: "POST", headers: {origin: "https://untrusted.example", "content-type": "application/x-www-form-urlencoded"}, body: "email=not-used"}), 403],
      [request("/api/auth/oauth2/token", {method: "OPTIONS"}), 204],
    ];
    for (const [req, status] of cases) {
      const response = await middleware(req);
      expect(response.status).toBe(status);
      expectProtection(response);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      if (status === 204) {
        expect(response.headers.get("access-control-allow-origin")).toBe("*");
        expect(response.headers.has("access-control-allow-credentials")).toBe(false);
      }
    }
  });

  it("preserves sandboxed preview CSP, cookies, and body while permitting only same-origin framing", async () => {
    const response = new Response("Preview document", {headers: {
      "content-security-policy": "sandbox allow-scripts; default-src https:; base-uri 'none'",
      "content-type": "text/html",
    }});
    response.headers.append("set-cookie", "one=fixture; HttpOnly; Secure");
    response.headers.append("set-cookie", "two=fixture; HttpOnly; Secure");
    const protectedResponse = applyAdminSecurityHeaders(request("/admin/ajax/themes/example/preview/"), response, "admin");
    const policy = protectedResponse.headers.get("content-security-policy");
    expect(policy).toContain("sandbox allow-scripts");
    expect(policy).toContain("base-uri 'none', base-uri 'self'");
    expect(policy).toContain(`frame-ancestors ${ORIGIN}`);
    expect(protectedResponse.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(protectedResponse.headers.getSetCookie()).toHaveLength(2);
    expect(await protectedResponse.text()).toBe("Preview document");
  });

  it("supports custom dashboard paths without applying the admin policy to public themes or media", () => {
    expectProtection(applyAdminSecurityHeaders(request("/private-dashboard/login/"), new Response("Login"), "private-dashboard"));
    for (const path of ["/", "/admin-public/", "/media/example.svg", "/api/v1/feed/"]) {
      const response = new Response("Public response", {headers: {"content-security-policy": "default-src https:"}});
      expect(applyAdminSecurityHeaders(request(path), response, "admin")).toBe(response);
    }
  });
});
