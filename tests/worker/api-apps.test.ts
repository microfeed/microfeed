import {env} from "cloudflare:workers";
import type {APIContext, APIRoute} from "astro";
import {beforeEach, describe, expect, it} from "vitest";
import {hashPassword} from "better-auth/crypto";
import {createMicrofeedAuth} from "@/server/auth/better-auth";
import {approvedApiApp, saveApprovedApiApp, listApprovedApiApps} from "@/server/auth/api-apps";
import {verifyOAuthAccessToken} from "@/server/auth/oauth-access";
import {updateApiAccessSettings} from "@/server/api/api-keys";
import {updateMcpSettings} from "@/server/mcp/settings";
import {apiDiscoveryResponse} from "@/server/api/discovery";
import {decideApiRequest} from "@/server/api/access";
import {ALL as authRoute} from "@/pages/api/auth/[...all]";
import {onRequest} from "@/middleware";
import {GET as oauthMetadata} from "@/pages/.well-known/oauth-authorization-server/api/auth";
import type {ApprovedApiApp} from "@/shared/ApiApps";

const ORIGIN = "https://apps.example.com";
const CALLBACK = "org.microfeed.client:/oauth/callback";
const OWNER = "api-app-owner";
let ownerCookie = "";
function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers); headers.set("cf-connecting-ip", "203.0.113.62");
  return new Request(new URL(path, ORIGIN), {...init, headers});
}
async function call(handler: APIRoute, req: Request, signedIn = false) {
  return await handler({request: req, url: new URL(req.url), params: {}, locals: signedIn ? {authUser: {id: OWNER}} : {}} as APIContext) as Response;
}
async function throughMiddleware(req: Request) {
  const context = {request: req, url: new URL(req.url), params: {}, locals: {}} as APIContext;
  return await onRequest(context, async () => authRoute(context)) as Response;
}
const definition = (clientId: string): ApprovedApiApp => ({clientId, name: "Test app", type: "native", redirectUris: [CALLBACK], scopes: ["content:read", "offline_access"], enabled: true});
const savePolicy = (app: ApprovedApiApp, creating = false) => saveApprovedApiApp(env.FEED_DB, ORIGIN, app, creating);
async function authorize(app: ApprovedApiApp & {revision?: number}, resource = ORIGIN, browserOrigin?: string, initiallySignedIn = true) {
  const verifier = "api-app-code-verifier-that-has-at-least-forty-three-characters";
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
  const query = new URLSearchParams({client_id: app.clientId, redirect_uri: app.redirectUris[0]!, response_type: "code", scope: app.scopes.join(" "), resource, code_challenge: challenge, code_challenge_method: "S256", state: "api-app-test"});
  let cookie = initiallySignedIn ? ownerCookie : "";
  const authorized = await call(authRoute, request(`/api/auth/oauth2/authorize?${query}`, {headers: {cookie}}));
  expect(authorized.status).toBe(302);
  let consentUrl = new URL(authorized.headers.get("location")!, ORIGIN);
  if (!initiallySignedIn) {
    expect(consentUrl.pathname).toBe("/admin/login/");
    expect(consentUrl.searchParams.get("resource")).toBe(resource);
    expect(consentUrl.searchParams.get("api_revision")).toBe(String(app.revision ?? 0));
    const signIn = await throughMiddleware(request("/api/auth/sign-in/email", {
      method: "POST", headers: {"content-type": "application/json", origin: ORIGIN},
      body: JSON.stringify({email: "owner@example.com", password: "api-app-password-for-tests", oauth_query: consentUrl.search.slice(1)}),
    }));
    expect(signIn.status).toBe(200);
    cookie = signIn.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
    consentUrl = new URL((await signIn.json() as {url: string}).url, ORIGIN);
    expect(consentUrl.pathname).toBe("/admin/api/oauth/consent/");
  }
  let callback = consentUrl;
  if (consentUrl.pathname === "/admin/api/oauth/consent/") {
    const consent = await call(authRoute, request("/api/auth/oauth2/consent", {method: "POST", headers: {"content-type": "application/json", cookie, origin: ORIGIN}, body: JSON.stringify({accept: true, oauth_query: consentUrl.search.slice(1)})}));
    expect(consent.status).toBe(200);
    callback = new URL((await consent.json() as {url: string}).url);
  }
  expect(callback.searchParams.get("state")).toBe("api-app-test");
  const response = await throughMiddleware(request("/api/auth/oauth2/token", {
    method: "POST", headers: {"content-type": "application/x-www-form-urlencoded", ...(browserOrigin ? {origin: browserOrigin, "sec-fetch-site": "cross-site"} : {})},
    body: new URLSearchParams({client_id: app.clientId, grant_type: "authorization_code", redirect_uri: app.redirectUris[0]!, code: callback.searchParams.get("code")!, code_verifier: verifier, resource}),
  }));
  expect(response.status).toBe(200);
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
  expect(response.headers.has("access-control-allow-credentials")).toBe(false);
  return await response.json() as {access_token: string; refresh_token: string};
}

beforeEach(async () => {
  await env.FEED_DB.batch([
    env.FEED_DB.prepare("DELETE FROM auth_user"), env.FEED_DB.prepare("DELETE FROM auth_rate_limit"),
    env.FEED_DB.prepare("DELETE FROM settings WHERE category IN ('mcpSettings', 'apiSettings')"),
    env.FEED_DB.prepare("DELETE FROM oauth_client WHERE clientId LIKE 'custom-%'"),
  ]);
  const now = new Date().toISOString();
  await env.FEED_DB.prepare("INSERT INTO auth_user (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, 'Owner', 'owner@example.com', 1, ?, ?, 'admin')").bind(OWNER, now, now).run();
  await env.FEED_DB.prepare("INSERT INTO auth_account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES ('api-app-account', ?, 'credential', ?, ?, ?, ?)").bind(OWNER, OWNER, await hashPassword("api-app-password-for-tests"), now, now).run();
  const req = request("/api/auth/sign-in/email", {method: "POST", headers: {"content-type": "application/json", origin: ORIGIN}, body: JSON.stringify({email: "owner@example.com", password: "api-app-password-for-tests"})});
  const signedIn = await createMicrofeedAuth(env, req).handler(req);
  expect(signedIn.status).toBe(200);
  ownerCookie = signedIn.headers.getSetCookie().map(cookie => cookie.split(";", 1)[0]).join("; ");
  await updateApiAccessSettings(env.FEED_DB, {enabled: true, publicDocsEnabled: false});
});

describe("server-approved API apps", () => {
  it("ships ready native registrations, reserves the extension, and preserves the CLI", async () => {
    expect((await listApprovedApiApps(env.FEED_DB)).map(x => x.clientId).sort()).toEqual(["microfeed-android", "microfeed-apple", "microfeed-browser-extension"]);
    expect(await approvedApiApp(env.FEED_DB, "microfeed-android")).toMatchObject({enabled: true, redirectUris: ["org.microfeed.android:/oauth/callback"]});
    expect(await approvedApiApp(env.FEED_DB, "microfeed-browser-extension")).toMatchObject({enabled: false, redirectUris: []});
    expect(await approvedApiApp(env.FEED_DB, "microfeed-cli")).toMatchObject({enabled: true, redirectUris: ["http://127.0.0.1:8977/callback"]});
    await expect(saveApprovedApiApp(env.FEED_DB, ORIGIN, definition("microfeed-cli"), true)).rejects.toMatchObject({status: 400});
  });

  it("connects approved Apple and custom API clients with MCP disabled", async () => {
    const apple = await approvedApiApp(env.FEED_DB, "microfeed-apple");
    expect(apple).toMatchObject({enabled: true, redirectUris: ["org.microfeed.apple:/oauth/callback"]});
    if (!apple) throw new Error("Missing built-in Apple registration");
    const credentials = await authorize(apple);
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).not.toBeNull();
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, `${ORIGIN}/mcp/`, false)).toBeNull();
    const apiRequest = request("/api/v1/sync/", {headers: {authorization: `Bearer ${credentials.access_token}`}});
    expect(await decideApiRequest(env.FEED_DB, apiRequest, "/api/v1/sync/", "built-in")).toBe("allow-integration");
    const refresh = await throughMiddleware(request("/api/auth/oauth2/token", {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({client_id: apple.clientId, grant_type: "refresh_token", refresh_token: credentials.refresh_token, resource: ORIGIN})}));
    expect(refresh.status).toBe(200);
    // Reusable backend policy remains available without exposing registration UI.
    const custom = definition("custom-new-platform"); await savePolicy(custom, true);
    expect(await verifyOAuthAccessToken(env.FEED_DB, (await authorize(custom)).access_token, ORIGIN)).not.toBeNull();
  });

  it("supports credential-free extension token exchange and protects cookie endpoints", async () => {
    const browser = {...definition("custom-extension"), type: "user-agent-based" as const, redirectUris: ["https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.chromiumapp.org/callback", "https://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.chromiumapp.org/callback"]};
    await savePolicy(browser, true);
    await authorize(browser, ORIGIN, "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    const preflight = await throughMiddleware(request("/api/auth/oauth2/token", {method: "OPTIONS", headers: {origin: "https://extension.example", "access-control-request-method": "POST"}}));
    expect(preflight.status).toBe(204);
    const cookieRequest = await throughMiddleware(request("/api/auth/oauth2/token", {method: "POST", headers: {origin: "https://extension.example", cookie: ownerCookie, "content-type": "application/x-www-form-urlencoded"}, body: "grant_type=authorization_code"}));
    expect(cookieRequest.status).toBe(403);
    const loginRequest = await throughMiddleware(request("/api/auth/sign-in/email", {method: "POST", headers: {origin: "https://extension.example", "content-type": "application/json"}, body: JSON.stringify({email: "owner@example.com", password: "api-app-password-for-tests"})}));
    expect(loginRequest.status).toBe(403);
    expect(loginRequest.headers.has("access-control-allow-origin")).toBe(false);
  });

  it("preserves the Apple app resource and policy through browser login, consent, and code exchange", async () => {
    const apple = await approvedApiApp(env.FEED_DB, "microfeed-apple");
    if (!apple) throw new Error("Missing built-in Apple registration");
    const credentials = await authorize(apple, ORIGIN, undefined, false);
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).not.toBeNull();
  });

  it("rejects revoked or sender-constrained access tokens instead of treating them as bearer grants", async () => {
    const apple = await approvedApiApp(env.FEED_DB, "microfeed-apple");
    if (!apple) throw new Error("Missing built-in Apple registration");
    const credentials = await authorize(apple);
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).not.toBeNull();
    await env.FEED_DB.prepare("UPDATE oauth_access_token SET revoked = CURRENT_TIMESTAMP WHERE clientId = ?").bind(apple.clientId).run();
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).toBeNull();
    await env.FEED_DB.prepare('UPDATE oauth_access_token SET revoked = NULL, confirmation = ? WHERE clientId = ?').bind('{"jkt":"synthetic-proof-key"}', apple.clientId).run();
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).toBeNull();
    await env.FEED_DB.prepare("UPDATE oauth_access_token SET confirmation = NULL WHERE clientId = ?").bind(apple.clientId).run();
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).not.toBeNull();
  });

  it("revokes API grants on policy changes while keeping MCP grants independent", async () => {
    const app = definition("custom-policy"); await savePolicy(app, true);
    const api = await authorize(app);
    await updateMcpSettings(env, {enabled: true});
    const mcp = await authorize(app, `${ORIGIN}/mcp/`);
    await savePolicy({...app, enabled: false});
    expect(await verifyOAuthAccessToken(env.FEED_DB, api.access_token, ORIGIN)).toBeNull();
    expect(await verifyOAuthAccessToken(env.FEED_DB, mcp.access_token, `${ORIGIN}/mcp/`, false)).not.toBeNull();
    const refresh = await throughMiddleware(request("/api/auth/oauth2/token", {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({client_id: app.clientId, grant_type: "refresh_token", refresh_token: api.refresh_token, resource: ORIGIN})}));
    expect(refresh.ok).toBe(false);
  });

  it("rejects unknown apps, unsafe callbacks, excessive scopes and missing PKCE", async () => {
    const app = definition("custom-validation"); await savePolicy(app, true);
    const base = new URLSearchParams({client_id: app.clientId, redirect_uri: CALLBACK, response_type: "code", scope: "content:read", resource: ORIGIN, code_challenge_method: "S256", code_challenge: "a".repeat(43)});
    for (const [field, value] of [["client_id", "unknown"], ["redirect_uri", "org.other.app:/callback"], ["scope", "content:write"], ["code_challenge_method", "plain"]]) {
      const query = new URLSearchParams(base); query.set(field!, value!);
      expect((await call(authRoute, request(`/api/auth/oauth2/authorize?${query}`, {headers: {cookie: ownerCookie}}))).status).toBe(400);
    }
    await expect(saveApprovedApiApp(env.FEED_DB, ORIGIN, {...app, redirectUris: ["https://*.example.com/callback"]}, false)).rejects.toMatchObject({status: 400});
    const query = new URLSearchParams(base); query.delete("resource");
    expect((await call(authRoute, request(`/api/auth/oauth2/authorize?${query}`, {headers: {cookie: ownerCookie}}))).status).toBe(400);
  });

  it("rejects stale-policy tokens and refresh families even if they race grant deletion", async () => {
    const app = definition("custom-concurrent-policy"); await savePolicy(app, true);
    const credentials = await authorize(app);
    // Model an old exchange completing just after the policy mutation removed
    // existing grants: the old family still carries the earlier policy revision.
    await env.FEED_DB.prepare("UPDATE oauth_client SET apiRevision = apiRevision + 1 WHERE clientId = ?").bind(app.clientId).run();
    expect(await verifyOAuthAccessToken(env.FEED_DB, credentials.access_token, ORIGIN)).toBeNull();
    const refresh = await throughMiddleware(request("/api/auth/oauth2/token", {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({client_id: app.clientId, grant_type: "refresh_token", refresh_token: credentials.refresh_token, resource: ORIGIN})}));
    expect(refresh.ok).toBe(false);
  });

  it("discovers the API and sync independently from MCP and public API docs", async () => {
    const metadata = await (await call(oauthMetadata, request("/.well-known/oauth-authorization-server/api/auth"))).json() as Record<string, unknown>;
    expect(metadata.token_endpoint_auth_methods_supported).toContain("none");
    expect(metadata.revocation_endpoint_auth_methods_supported).toContain("none");
    expect(metadata).not.toHaveProperty("registration_endpoint");
    const response = await apiDiscoveryResponse(env, request("/.well-known/microfeed"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({oauth_resource: ORIGIN, client_registration: "built-in", sync: {url: `${ORIGIN}/api/v1/sync/`, versions: [1]}});
    expect((await apiDiscoveryResponse(env, request("/.well-known/oauth-protected-resource/api"))).status).toBe(200);
    await updateApiAccessSettings(env.FEED_DB, {enabled: false, publicDocsEnabled: false});
    expect((await apiDiscoveryResponse(env, request("/.well-known/microfeed"))).status).toBe(404);
  });

  it("does not let dynamic MCP registration approve itself for the API", async () => {
    await updateMcpSettings(env, {enabled: true});
    const response = await call(authRoute, request("/api/auth/oauth2/register", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({
      client_name: "Unapproved MCP client", redirect_uris: ["https://mcp-client.example/callback"],
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      scope: "content:read", apiApproved: 1, apiEnabled: 1, metadata: {apiApproved: 1},
    })}));
    expect(response.ok).toBe(true);
    const {client_id: clientId} = await response.json() as {client_id: string};
    expect(await approvedApiApp(env.FEED_DB, clientId)).toBeNull();
    await expect(saveApprovedApiApp(env.FEED_DB, ORIGIN, {...definition(clientId), name: "Cannot overwrite a dynamic client"}, true)).rejects.toMatchObject({status: 409});
  });
});
