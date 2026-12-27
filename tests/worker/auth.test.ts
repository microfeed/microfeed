import {env} from "cloudflare:workers";
import {createOTP} from "@better-auth/utils/otp";
import {base32} from "@better-auth/utils/base32";
import {hashPassword, symmetricEncrypt} from "better-auth/crypto";
import {oauthProviderAuthServerMetadata} from "@better-auth/oauth-provider";
import type {APIContext} from "astro";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {onRequest} from "@/middleware";
import FeedDb from "@/server/feed/FeedDb";
import {createMicrofeedAuth} from "@/server/auth/better-auth";
import {createPasskeyStepUpCookie} from "@/server/auth/account-security";
import {decideApiRequest} from "@/server/api/access";
import {updateApiAccessSettings} from "@/server/api/api-keys";
import {
  listOAuthApplicationAccess,
  listOAuthConsents,
  revokeOAuthApplicationAccess,
  revokeOAuthConnectionAndTokens,
  revokeOAuthConsentAndTokens,
} from "@/server/auth/oauth-admin";
import {API_BASE_PATH} from "@/shared/ApiVersion";
import {OAUTH_ACCESS_TOKEN_PREFIX, OAUTH_REFRESH_TOKEN_PREFIX} from "@/shared/OAuth";
import {ALL, hasExactRegisteredRedirect} from "@/pages/api/auth/[...all]";
import {POST as changeAccountEmail} from "@/pages/[adminPath]/ajax/account/email";
import {POST as changeAccountPassword} from "@/pages/[adminPath]/ajax/account/password";

const ORIGIN = "https://feed.example.com";

async function seedOwner(): Promise<void> {
  const now = new Date().toISOString();
  const password = await hashPassword("correct horse battery staple");
  await env.FEED_DB.batch([
    env.FEED_DB.prepare('DELETE FROM "auth_rate_limit"'),
    env.FEED_DB.prepare('DELETE FROM "auth_session"'),
    env.FEED_DB.prepare('DELETE FROM "auth_account"'),
    env.FEED_DB.prepare('DELETE FROM "auth_user"'),
    env.FEED_DB.prepare(
      'INSERT INTO "auth_user" ' +
      '("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "role") ' +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      "owner-id",
      "owner@example.com",
      "owner@example.com",
      1,
      now,
      now,
      "admin",
    ),
    env.FEED_DB.prepare(
      'INSERT INTO "auth_account" ' +
      '("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt") ' +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      "account-id",
      "owner-id",
      "credential",
      "owner-id",
      password,
      now,
      now,
    ),
  ]);
}

function authRequest(
  pathname: string,
  init: RequestInit = {},
): Request {
  return new Request(`${ORIGIN}${pathname}`, {
    ...init,
    headers: {
      "cf-connecting-ip": "203.0.113.10",
      origin: ORIGIN,
      ...init.headers,
    },
  });
}

async function ownerCookie(): Promise<string> {
  const request = authRequest("/api/auth/sign-in/email", {
    body: JSON.stringify({
      email: "owner@example.com",
      password: "correct horse battery staple",
    }),
    headers: {"content-type": "application/json"},
    method: "POST",
  });
  const response = await createMicrofeedAuth(env, request).handler(request);
  return response.headers.get("set-cookie")!.split(";", 1)[0]!;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_")
    .replace(/=+$/u, "");
}

async function pkceChallenge(verifier: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  )));
}

async function authorize(
  cookie: string,
  options: {accept?: boolean; scope?: string; verifier?: string} = {},
): Promise<{code?: string; error?: string; state?: string}> {
  const verifier = options.verifier ?? "a".repeat(64);
  const state = "expected-state";
  const url = new URL("/api/auth/oauth2/authorize", ORIGIN);
  url.search = new URLSearchParams({
    client_id: "microfeed-cli",
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    prompt: "consent",
    redirect_uri: "http://127.0.0.1:8977/callback",
    response_type: "code",
    scope: options.scope ?? "content:read offline_access",
    state,
  }).toString();
  const authorizationRequest = authRequest(`${url.pathname}${url.search}`, {
    headers: {cookie},
  });
  const authorization = await createMicrofeedAuth(env, authorizationRequest)
    .handler(authorizationRequest);
  expect(authorization.status).toBe(302);
  const consentUrl = new URL(authorization.headers.get("location")!, ORIGIN);
  expect(consentUrl.pathname).toBe("/admin/api/oauth/consent/");

  const consentRequest = authRequest("/api/auth/oauth2/consent", {
    body: JSON.stringify({
      accept: options.accept ?? true,
      oauth_query: consentUrl.search.slice(1),
    }),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      cookie,
    },
    method: "POST",
  });
  const consent = await createMicrofeedAuth(env, consentRequest)
    .handler(consentRequest);
  expect(consent.status).toBe(200);
  const callback = new URL((await consent.json() as {url: string}).url);
  return {
    code: callback.searchParams.get("code") ?? undefined,
    error: callback.searchParams.get("error") ?? undefined,
    state: callback.searchParams.get("state") ?? undefined,
  };
}

async function exchangeCode(code: string, verifier = "a".repeat(64)) {
  const request = authRequest("/api/auth/oauth2/token", {
    body: new URLSearchParams({
      client_id: "microfeed-cli",
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: "http://127.0.0.1:8977/callback",
    }),
    headers: {"content-type": "application/x-www-form-urlencoded"},
    method: "POST",
  });
  return await createMicrofeedAuth(env, request).handler(request);
}

async function authRoute(request: Request): Promise<Response> {
  return await ALL({request} as Parameters<typeof ALL>[0]);
}

async function authorizeConnection(
  cookie: string,
  connectionId: string,
  connectionName: string,
): Promise<{code: string; refreshToken: string; accessToken: string}> {
  const verifier = "c".repeat(64);
  const url = new URL("/api/auth/oauth2/authorize", ORIGIN);
  url.search = new URLSearchParams({
    client_id: "microfeed-cli",
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    microfeed_connection_id: connectionId,
    microfeed_connection_name: connectionName,
    prompt: "consent",
    redirect_uri: "http://127.0.0.1:8977/callback",
    response_type: "code",
    scope: "content:read offline_access",
    state: "connection-state",
  }).toString();
  const authorization = await authRoute(authRequest(
    `${url.pathname}${url.search}`,
    {headers: {cookie}},
  ));
  expect(authorization.status).toBe(302);
  const connectionCookie = authorization.headers.getSetCookie().find((value) =>
    value.startsWith("microfeed.oauth_connection=")
  )?.split(";", 1)[0];
  expect(connectionCookie).toBeTruthy();
  const consentUrl = new URL(authorization.headers.get("location")!, ORIGIN);
  const consent = await authRoute(authRequest("/api/auth/oauth2/consent", {
    body: JSON.stringify({
      accept: true,
      oauth_query: consentUrl.search.slice(1),
    }),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      cookie: `${cookie}; ${connectionCookie}`,
    },
    method: "POST",
  }));
  expect(consent.status).toBe(200);
  const callback = new URL((await consent.json() as {url: string}).url);
  const code = callback.searchParams.get("code")!;
  const tokenResponse = await exchangeCode(code, verifier);
  expect(tokenResponse.status).toBe(200);
  const tokens = await tokenResponse.json() as {
    access_token: string;
    refresh_token: string;
  };
  return {
    accessToken: tokens.access_token,
    code,
    refreshToken: tokens.refresh_token,
  };
}

beforeEach(seedOwner);

const password = "correct horse battery staple";
const credentials = {email: "owner@example.com", password};

async function authPost(path: string, body: object, cookie = "") {
  const request = authRequest(`/api/auth/${path}`, {
    body: JSON.stringify(body),
    headers: {cookie, "content-type": "application/json"},
    method: "POST",
  });
  return createMicrofeedAuth(env, request).handler(request);
}

function authCookie(response: Response, name = "session_token") {
  return response.headers.getSetCookie().find(value =>
    value.includes(`microfeed.${name}=`) && !value.includes("Max-Age=0")
  )?.split(";", 1)[0] ?? "";
}

async function beginSetup(cookie: string, action = "setup") {
  const start = await authPost("two-factor/manage", {action, password}, cookie);
  expect(start.status).toBe(200);
  expect(start.headers.get("cache-control")).toContain("no-store");
  const {setupId, uri} = await start.json<{setupId: string; uri: string}>();
  const otp = createOTP(base32.decode(new URL(uri).searchParams.get("secret")!));
  const code = await otp.totp();
  return {setupId, code, otp};
}

async function enroll(cookie: string) {
  const {setupId, code, otp} = await beginSetup(cookie);
  const confirmed = await authPost("two-factor/confirm", {setupId, code}, cookie);
  expect(confirmed.status).toBe(200);
  expect(confirmed.headers.get("cache-control")).toContain("no-store");
  const {codes} = await confirmed.json<{codes: string[]}>();
  expect(new Set(codes).size).toBe(10);
  return {codes, otp};
}

async function challenge() {
  const response = await authPost("sign-in/email", credentials);
  expect(await response.json()).toMatchObject({twoFactorRedirect: true, twoFactorMethods: ["totp"]});
  expect(authCookie(response)).toBe("");
  const cookie = authCookie(response, "two_factor");
  expect(cookie).toBeTruthy();
  return cookie;
}

describe("optional password two-factor authentication", () => {
  it("requires the current password and never enables an expired or unconfirmed setup", async () => {
    const cookie = await ownerCookie();
    const rejected = await authPost("two-factor/manage", {
      action: "setup", password: "incorrect password",
    }, cookie);
    expect(rejected.ok).toBe(false);
    const {setupId, code} = await beginSetup(cookie);
    await env.FEED_DB.prepare("UPDATE auth_two_factor_setup SET expiresAt = 0").run();
    expect((await authPost("two-factor/confirm", {setupId, code}, cookie)).ok).toBe(false);
    expect(authCookie(await authPost("sign-in/email", credentials))).toBeTruthy();
  });

  it("keeps login optional until confirmation, then requires a single-use app code per login", async () => {
    const cookie = await ownerCookie();
    const {setupId, code, otp} = await beginSetup(cookie);
    expect(authCookie(await authPost("sign-in/email", credentials))).toBeTruthy();
    expect((await authPost("two-factor/confirm", {setupId, code}, cookie)).status).toBe(200);
    const first = await challenge();
    const second = await challenge();
    const current = await otp.hotp(Math.floor(Date.now() / 30000) + 1);
    expect((await authPost("two-factor/verify-totp", {code: current, trustDevice: true}, first)).ok).toBe(false);
    const attempts = await Promise.all([first, second].map(pending =>
      authPost("two-factor/verify-totp", {code: current}, pending)
    ));
    expect(attempts.map(result => result.status).sort()).toEqual([200, 401]);
    expect(attempts.filter(result => authCookie(result))).toHaveLength(1);
    expect(await attempts.find(result => !result.ok)!.json()).toMatchObject({code: "CODE_USED"});
    const verifiedSession = authCookie(attempts.find(result => result.ok)!);
    expect((await authPost("two-factor/manage", {password, action: "disable"}, verifiedSession)).ok).toBe(true);
    expect(authCookie(await authPost("sign-in/email", credentials))).toBeTruthy();
  });

  it("accepts the last recovery code once and lets that session replace a lost phone", async () => {
    const original = await ownerCookie();
    const other = await ownerCookie();
    const {codes} = await enroll(original);
    const change = {password, action: "disable"};
    expect((await authPost("two-factor/manage", change, other)).status).toBe(403);
    expect((await authPost("two-factor/disable", {password}, other)).ok).toBe(false);
    const lastCode = await symmetricEncrypt({
      key: env.BETTER_AUTH_SECRET,
      data: JSON.stringify([codes[0]]),
    });
    await env.FEED_DB.prepare("UPDATE auth_two_factor SET backupCodes = ?").bind(lastCode).run();
    const first = await challenge();
    const second = await challenge();
    const body = {code: codes[0]};
    const attempts = await Promise.all([first, second].map(pending =>
      authPost("two-factor/verify-backup-code", body, pending)
    ));
    expect(attempts.filter(result => result.ok)).toHaveLength(1);
    expect(attempts.filter(result => authCookie(result))).toHaveLength(1);
    const session = authCookie(attempts.find(result => result.ok)!);
    const {setupId, code} = await beginSetup(session, "replace");
    const pending = await challenge();
    expect((await authPost("two-factor/confirm", {setupId, code}, session)).ok).toBe(true);
    const expired = await authPost("two-factor/verify-totp", {code}, pending);
    expect(await expired.json()).toMatchObject({code: "INVALID_TWO_FACTOR_COOKIE"});
  });

  it("expires challenges and rejects stale codes and cross-session enrollment", async () => {
    const owner = await ownerCookie();
    const other = await ownerCookie();
    const {setupId, code, otp} = await beginSetup(owner);
    expect((await authPost("two-factor/confirm", {setupId, code}, other)).ok).toBe(false);
    expect((await authPost("two-factor/confirm", {setupId, code}, owner)).ok).toBe(true);
    const pending = await challenge();
    const stale = await otp.hotp(Math.floor(Date.now() / 30000) - 10);
    expect((await authPost("two-factor/verify-totp", {code: stale}, pending)).ok).toBe(false);
    await env.FEED_DB.prepare("UPDATE auth_verification SET expiresAt = ? WHERE identifier LIKE '2fa-%'")
      .bind(new Date(0).toISOString()).run();
    const next = await otp.hotp(Math.floor(Date.now() / 30000) + 1);
    expect((await authPost("two-factor/verify-totp", {code: next}, pending)).ok).toBe(false);
    const profileChange = await authPost("admin/update-user", {
      userId: "owner-id", data: {twoFactorEnabled: false},
    }, owner);
    expect(profileChange.ok).toBe(false);
    await challenge();
  });

  it("requires a fresh code in an older session and invalidates the previous recovery set", async () => {
    const owner = await ownerCookie();
    const other = await ownerCookie();
    const {codes, otp} = await enroll(owner);
    const regenerate = {action: "regenerate", password};
    expect((await authPost("two-factor/manage", regenerate, other)).status).toBe(403);
    const next = await otp.hotp(Math.floor(Date.now() / 30000) + 1);
    expect((await authPost("two-factor/verify-totp", {code: next}, other)).ok).toBe(true);
    const response = await authPost("two-factor/manage", regenerate, other);
    const updated = await response.json<{codes: string[]}>();
    expect(updated.codes).toHaveLength(10);
    const pending = await challenge();
    const verify = (code: string) => authPost("two-factor/verify-backup-code", {code}, pending);
    expect((await verify(codes[0]!)).ok).toBe(false);
    expect(authCookie(await verify(updated.codes[0]!))).toBeTruthy();
  });

  it("keeps restored owners locked until operator recovery, even with a correct password", async () => {
    await env.FEED_DB.prepare("UPDATE auth_user SET twoFactorEnabled = 1").run();
    const response = await authPost("sign-in/email", credentials);
    expect(await response.json()).toMatchObject({twoFactorRedirect: true, twoFactorMethods: []});
    expect(authCookie(response)).toBe("");
    expect(await env.FEED_DB.prepare("SELECT count(*) FROM auth_session").first("count(*)")).toBe(0);
  });
});

describe("Better Auth on Workers with D1", () => {
  it("loads only the live session and shell data and immediately honors revocation", async () => {
    const cookie = await ownerCookie();
    const visit = async (path: string) => {
      const request = authRequest(path, {headers: {cookie}});
      const context = {request, url: new URL(request.url), params: {}, locals: {}} as APIContext;
      const response = await onRequest(context, async () => new Response("dashboard", {
        headers: {"Server-Timing": "existing;dur=1"},
      })) as Response;
      return {response, locals: context.locals};
    };
    await new FeedDb(env, authRequest("/admin/")).getContent();
    const queries = vi.spyOn(env.FEED_DB, "prepare");
    try {
      const {response, locals} = await visit("/admin/settings/");
      expect(response.status).toBe(200);
      expect(locals.authUser?.email).toBe("owner@example.com");
      expect(locals.authSession?.userId).toBe("owner-id");
      expect(locals.feedContent?.channel).toBeDefined();
      expect(locals.feedContent?.items).toBeUndefined();
      // One joined lookup plus the two statements in the shared feed batch.
      expect(queries).toHaveBeenCalledTimes(3);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const timing = response.headers.get("server-timing");
      for (const metric of ["existing", "mf_auth", "mf_feed", "mf_route", "mf_total"]) {
        expect(timing).toMatch(new RegExp(`${metric};dur=\\d+`));
      }
      expect(timing).not.toContain("mf_collection");
    } finally {
      queries.mockRestore();
    }
    const pages = await visit("/admin/pages/");
    expect(pages.locals.adminCollection?.pages?.items).toBeDefined();
    expect(pages.response.headers.get("server-timing")).toContain("mf_collection;dur=");
    const ajax = await visit("/admin/ajax/items/");
    expect(ajax.locals.feedDb).toBeUndefined();
    expect(ajax.response.headers.get("server-timing")).not.toContain("mf_feed");

    await env.FEED_DB.prepare("DELETE FROM auth_session").run();
    const denied = await visit("/admin/pages/");
    expect(denied.response.status).toBe(302);
    expect(denied.response.headers.has("server-timing")).toBe(false);
    expect(denied.locals.adminCollection).toBeUndefined();
    expect((await visit("/admin/ajax/items/")).response.status).toBe(401);
  });

  it("publishes same-origin authorization metadata without registration or owner data", async () => {
    const request = authRequest(
      "/.well-known/oauth-authorization-server/api/auth",
    );
    const response = await oauthProviderAuthServerMetadata(
      createMicrofeedAuth(env, request),
    )(request);
    expect(response.status).toBe(200);
    const metadata = await response.json() as Record<string, unknown>;
    expect(metadata).toMatchObject({
      authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
      code_challenge_methods_supported: ["S256"],
      issuer: `${ORIGIN}/api/auth`,
      token_endpoint: `${ORIGIN}/api/auth/oauth2/token`,
    });
    expect(metadata).not.toHaveProperty("dynamic_client_registration_supported");
    expect(metadata).not.toHaveProperty("registration_endpoint");
    expect(JSON.stringify(metadata)).not.toMatch(
      /owner@example|BETTER_AUTH_SECRET|instanceId|accountId/iu,
    );
  });

  it("requires an exact registered OAuth redirect URL", async () => {
    const exact = authRequest(
      "/api/auth/oauth2/authorize?client_id=microfeed-cli&" +
      "redirect_uri=http%3A%2F%2F127.0.0.1%3A8977%2Fcallback",
    );
    const changedPort = authRequest(
      "/api/auth/oauth2/authorize?client_id=microfeed-cli&" +
      "redirect_uri=http%3A%2F%2F127.0.0.1%3A8978%2Fcallback",
    );
    expect(await hasExactRegisteredRedirect(exact)).toBe(true);
    expect(await hasExactRegisteredRedirect(changedPort)).toBe(false);
  });

  it("signs in, reads a revocable D1 session, and signs out", async () => {
    const signInRequest = authRequest("/api/auth/sign-in/email", {
      body: JSON.stringify({
        email: "owner@example.com",
        password: "correct horse battery staple",
      }),
      headers: {"content-type": "application/json"},
      method: "POST",
    });
    const signIn = await createMicrofeedAuth(
      env,
      signInRequest,
    ).handler(signInRequest);
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.get("set-cookie")?.split(";", 1)[0];
    expect(cookie).toContain("microfeed.session_token=");

    const sessionRequest = authRequest("/api/auth/get-session", {
      headers: {cookie: cookie!},
    });
    const session = await createMicrofeedAuth(
      env,
      sessionRequest,
    ).handler(sessionRequest);
    expect(session.status).toBe(200);
    expect(await session.json()).toMatchObject({
      user: {
        email: "owner@example.com",
        role: "admin",
      },
    });

    const signOutRequest = authRequest("/api/auth/sign-out", {
      body: "{}",
      headers: {
        "content-type": "application/json",
        cookie: cookie!,
      },
      method: "POST",
    });
    const signOut = await createMicrofeedAuth(
      env,
      signOutRequest,
    ).handler(signOutRequest);
    expect(signOut.status).toBe(200);

    const remaining = await env.FEED_DB.prepare(
      'SELECT COUNT(*) AS "count" FROM "auth_session"',
    ).first<{count: number}>();
    expect(remaining?.count).toBe(0);
  });

  it("rejects public signup and invalid credentials", async () => {
    const signUpRequest = authRequest("/api/auth/sign-up/email", {
      body: JSON.stringify({
        email: "someone@example.com",
        name: "Someone",
        password: "another private password",
      }),
      headers: {"content-type": "application/json"},
      method: "POST",
    });
    const signUp = await createMicrofeedAuth(
      env,
      signUpRequest,
    ).handler(signUpRequest);
    expect(signUp.ok).toBe(false);

    const signInRequest = authRequest("/api/auth/sign-in/email", {
      body: JSON.stringify({
        email: "owner@example.com",
        password: "not the right password",
      }),
      headers: {"content-type": "application/json"},
      method: "POST",
    });
    const signIn = await createMicrofeedAuth(
      env,
      signInRequest,
    ).handler(signInRequest);
    expect(signIn.ok).toBe(false);
    expect(await signIn.text()).not.toContain("owner@example.com");
  });

  it("requires a password-bound proof before passkey registration", async () => {
    const cookie = await ownerCookie();
    const request = authRequest(
      "/api/auth/passkey/generate-register-options?name=Home%20Mac",
      {headers: {cookie}},
    );
    const rejected = await authRoute(request);
    expect(rejected.status).toBe(403);
    expect(await rejected.json()).toMatchObject({
      code: "PASSKEY_REAUTH_REQUIRED",
    });

    const proof = await createPasskeyStepUpCookie(
      request,
      env.BETTER_AUTH_SECRET,
      {action: "add", userId: "owner-id"},
    );
    const confirmed = await authRoute(authRequest(
      "/api/auth/passkey/generate-register-options?name=Home%20Mac",
      {headers: {cookie: `${cookie}; ${proof.split(";", 1)[0]}`}},
    ));
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({
      rp: {id: "feed.example.com", name: "microfeed"},
      user: {displayName: "owner@example.com", name: "Home Mac"},
    });
  });

  it("changes the password while preserving the current browser and app access", async () => {
    const currentCookie = await ownerCookie();
    await ownerCookie();
    const approved = await authorize(currentCookie);
    await exchangeCode(approved.code!);

    const request = authRequest("/admin/ajax/account/password/", {
      body: JSON.stringify({
        confirmation: "new correct horse battery staple",
        currentPassword: "correct horse battery staple",
        newPassword: "new correct horse battery staple",
      }),
      headers: {
        "content-type": "application/json",
        cookie: currentCookie,
      },
      method: "POST",
    });
    const response = await changeAccountPassword({
      locals: {authUser: {id: "owner-id"}},
      request,
    } as Parameters<typeof changeAccountPassword>[0]);
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join(";")).toContain(
      "microfeed.session_token=",
    );
    const counts = await env.FEED_DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM "auth_session" WHERE "userId" = 'owner-id') AS "sessions",
         (SELECT COUNT(*) FROM "oauth_consent" WHERE "userId" = 'owner-id') AS "consents"`,
    ).first<{consents: number; sessions: number}>();
    expect(counts).toEqual({consents: 1, sessions: 1});
  });

  it("changes the email, signs out built-in sessions, and preserves app access", async () => {
    const cookie = await ownerCookie();
    const approved = await authorize(cookie);
    await exchangeCode(approved.code!);
    const request = authRequest("/admin/ajax/account/email/", {
      body: JSON.stringify({
        currentPassword: "correct horse battery staple",
        email: "new-owner@example.com",
      }),
      headers: {"content-type": "application/json", cookie},
      method: "POST",
    });
    const response = await changeAccountEmail({
      locals: {authUser: {id: "owner-id"}},
      request,
    } as Parameters<typeof changeAccountEmail>[0]);
    expect(response.status).toBe(200);
    const account = await env.FEED_DB.prepare(
      `SELECT
         (SELECT "email" FROM "auth_user" WHERE "id" = 'owner-id') AS "email",
         (SELECT COUNT(*) FROM "auth_session" WHERE "userId" = 'owner-id') AS "sessions",
         (SELECT COUNT(*) FROM "oauth_consent" WHERE "userId" = 'owner-id') AS "consents"`,
    ).first<{consents: number; email: string; sessions: number}>();
    expect(account).toEqual({
      consents: 1,
      email: "new-owner@example.com",
      sessions: 0,
    });
  });

  it.each([false, true])("continues OAuth after all login steps (2FA enabled: %s)", async enabled => {
    const enrollment = enabled ? await enroll(await ownerCookie()) : null;
    const verifier = "a".repeat(64);
    const query = new URLSearchParams({
      client_id: "microfeed-cli",
      code_challenge: await pkceChallenge(verifier),
      code_challenge_method: "S256",
      redirect_uri: "http://127.0.0.1:8977/callback",
      response_type: "code",
      scope: "content:read offline_access",
      state: "login-state",
    });
    const authorizationRequest = authRequest(
      `/api/auth/oauth2/authorize?${query}`,
    );
    const authorization = await createMicrofeedAuth(env, authorizationRequest)
      .handler(authorizationRequest);
    expect(authorization.status).toBe(302);
    const loginUrl = new URL(authorization.headers.get("location")!, ORIGIN);
    expect(loginUrl.pathname).toBe("/admin/login/");
    expect(loginUrl.searchParams.get("sig")).toBeTruthy();

    const signInRequest = authRequest("/api/auth/sign-in/email", {
      body: JSON.stringify({
        email: "owner@example.com",
        oauth_query: loginUrl.search.slice(1),
        password: "correct horse battery staple",
      }),
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      method: "POST",
    });
    const signIn = await createMicrofeedAuth(env, signInRequest)
      .handler(signInRequest);
    expect(signIn.status).toBe(200);
    let completed = signIn;
    if (enrollment) {
      expect(authCookie(signIn)).toBe("");
      expect(await signIn.json()).toMatchObject({twoFactorRedirect: true});
      completed = await authPost("two-factor/verify-backup-code", {
        code: enrollment.codes[0],
        oauth_query: loginUrl.search.slice(1),
      }, authCookie(signIn, "two_factor"));
      expect(authCookie(completed)).toBeTruthy();
    }
    const consentUrl = new URL((await completed.json() as {url: string}).url, ORIGIN);
    expect(consentUrl.pathname).toBe("/admin/api/oauth/consent/");
    expect(consentUrl.searchParams.get("state")).toBe("login-state");
  });

  it("approves and denies the official CLI with signed consent and S256 PKCE", async () => {
    const cookie = await ownerCookie();
    const denied = await authorize(cookie, {accept: false});
    expect(denied).toMatchObject({
      error: "access_denied",
      state: "expected-state",
    });

    const approved = await authorize(cookie);
    expect(approved.state).toBe("expected-state");
    const tokenResponse = await exchangeCode(approved.code!);
    expect(tokenResponse.status).toBe(200);
    const tokens = await tokenResponse.json() as {
      access_token: string;
      expires_in: number;
      refresh_token: string;
      scope: string;
    };
    expect(tokens.access_token).toMatch(new RegExp(`^${OAUTH_ACCESS_TOKEN_PREFIX}`));
    expect(tokens.refresh_token).toMatch(new RegExp(`^${OAUTH_REFRESH_TOKEN_PREFIX}`));
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.scope.split(" ")).toEqual(["content:read", "offline_access"]);

    const second = await authorize(cookie);
    const badVerifier = await exchangeCode(second.code!, "b".repeat(64));
    expect(badVerifier.ok).toBe(false);
    expect(await badVerifier.text()).not.toContain(second.code!);
  });

  it("enforces OAuth scopes, expiry, refresh rotation, and immediate revocation", async () => {
    const cookie = await ownerCookie();
    const approved = await authorize(cookie);
    const tokenResponse = await exchangeCode(approved.code!);
    const tokens = await tokenResponse.json() as {
      access_token: string;
      refresh_token: string;
    };
    await updateApiAccessSettings(env.FEED_DB, {
      enabled: true,
      publicDocsEnabled: false,
    });
    const readRequest = authRequest(`${API_BASE_PATH}feed/`, {
      headers: {authorization: `Bearer ${tokens.access_token}`},
    });
    expect(await decideApiRequest(
      env.FEED_DB,
      readRequest,
      `${API_BASE_PATH}feed/`,
      "built-in",
    )).toBe("allow-integration");
    const writeRequest = authRequest(`${API_BASE_PATH}items/`, {
      headers: {authorization: `Bearer ${tokens.access_token}`},
      method: "POST",
    });
    expect(await decideApiRequest(
      env.FEED_DB,
      writeRequest,
      `${API_BASE_PATH}items/`,
      "built-in",
    )).toBe("insufficient-scope");
    await env.FEED_DB.prepare(
      'UPDATE "oauth_access_token" SET "expiresAt" = ? WHERE "userId" = ?',
    ).bind(new Date(Date.now() - 60_000).toISOString(), "owner-id").run();
    expect(await decideApiRequest(
      env.FEED_DB,
      readRequest,
      `${API_BASE_PATH}feed/`,
      "built-in",
    )).toBe("unauthorized");

    const refreshRequest = authRequest("/api/auth/oauth2/token", {
      body: new URLSearchParams({
        client_id: "microfeed-cli",
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      }),
      headers: {"content-type": "application/x-www-form-urlencoded"},
      method: "POST",
    });
    const refreshed = await createMicrofeedAuth(env, refreshRequest)
      .handler(refreshRequest);
    expect(refreshed.status).toBe(200);
    const rotated = await refreshed.json() as {
      access_token: string;
      refresh_token: string;
    };
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const revokeRequest = authRequest("/api/auth/oauth2/revoke", {
      body: new URLSearchParams({
        client_id: "microfeed-cli",
        token: rotated.refresh_token,
        token_type_hint: "refresh_token",
      }),
      headers: {"content-type": "application/x-www-form-urlencoded"},
      method: "POST",
    });
    expect((await authRoute(revokeRequest)).ok).toBe(true);
    const revokedRequest = authRequest(`${API_BASE_PATH}feed/`, {
      headers: {authorization: `Bearer ${rotated.access_token}`},
    });
    expect(await decideApiRequest(
      env.FEED_DB,
      revokedRequest,
      `${API_BASE_PATH}feed/`,
      "built-in",
    )).toBe("unauthorized");

    const replayRequest = authRequest("/api/auth/oauth2/token", {
      body: new URLSearchParams({
        client_id: "microfeed-cli",
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      }),
      headers: {"content-type": "application/x-www-form-urlencoded"},
      method: "POST",
    });
    expect((await createMicrofeedAuth(env, replayRequest).handler(replayRequest)).ok)
      .toBe(false);
  });

  it("groups independent CLI computers and revokes one token family at a time", async () => {
    const cookie = await ownerCookie();
    const homeId = "86fe12c4-35a2-4f90-8b44-f14740c14551";
    const workId = "e5438d3a-fdf0-4328-9d55-1d14681d3e0c";
    const home = await authorizeConnection(cookie, homeId, "Home Mac");
    const work = await authorizeConnection(cookie, workId, "Work laptop");

    const applications = await listOAuthApplicationAccess(
      env.FEED_DB,
      "owner-id",
    );
    expect(applications).toHaveLength(1);
    expect(applications[0]).toMatchObject({
      clientId: "microfeed-cli",
      name: "microfeed CLI",
    });
    expect(applications[0]?.connections).toEqual(expect.arrayContaining([
      expect.objectContaining({active: true, id: workId, name: "Work laptop"}),
      expect.objectContaining({active: true, id: homeId, name: "Home Mac"}),
    ]));

    const refresh = authRequest("/api/auth/oauth2/token", {
      body: new URLSearchParams({
        client_id: "microfeed-cli",
        grant_type: "refresh_token",
        refresh_token: home.refreshToken,
      }),
      headers: {"content-type": "application/x-www-form-urlencoded"},
      method: "POST",
    });
    const refreshedResponse = await createMicrofeedAuth(env, refresh).handler(refresh);
    expect(refreshedResponse.ok).toBe(true);
    const refreshedTokens = await refreshedResponse.json() as {
      refresh_token: string;
    };
    const refreshedReference = await env.FEED_DB.prepare(
      `SELECT "referenceId" FROM "oauth_refresh_token"
       WHERE "clientId" = 'microfeed-cli'
         AND "referenceId" = ?1
         AND "revoked" IS NULL
       ORDER BY "createdAt" DESC LIMIT 1`,
    ).bind(homeId).first<{referenceId: string}>();
    expect(refreshedReference?.referenceId).toBe(homeId);

    expect(await revokeOAuthConnectionAndTokens(
      env.FEED_DB,
      "owner-id",
      "microfeed-cli",
      workId,
    )).toBe(true);
    await updateApiAccessSettings(env.FEED_DB, {
      enabled: true,
      publicDocsEnabled: false,
    });
    expect(await decideApiRequest(
      env.FEED_DB,
      authRequest(`${API_BASE_PATH}feed/`, {
        headers: {authorization: `Bearer ${work.accessToken}`},
      }),
      `${API_BASE_PATH}feed/`,
      "built-in",
    )).toBe("unauthorized");

    const revoke = authRequest("/api/auth/oauth2/revoke", {
      body: new URLSearchParams({
        client_id: "microfeed-cli",
        token: refreshedTokens.refresh_token,
        token_type_hint: "refresh_token",
      }),
      headers: {"content-type": "application/x-www-form-urlencoded"},
      method: "POST",
    });
    expect((await authRoute(revoke)).ok).toBe(true);
    expect(await listOAuthApplicationAccess(env.FEED_DB, "owner-id"))
      .toMatchObject([{
        connections: [{active: false, id: homeId, name: "Home Mac"}],
      }]);
    expect(await revokeOAuthApplicationAccess(
      env.FEED_DB,
      "owner-id",
      "microfeed-cli",
    )).toBe(true);
    expect(await listOAuthApplicationAccess(env.FEED_DB, "owner-id"))
      .toEqual([]);
  });

  it("revokes grants and rejects dynamic client registration", async () => {
    const cookie = await ownerCookie();
    const approved = await authorize(cookie, {scope: "content:read"});
    const tokens = await (await exchangeCode(approved.code!)).json() as {
      access_token: string;
    };
    const [consent] = await listOAuthConsents(env.FEED_DB, "owner-id");
    expect(consent?.clientId).toBe("microfeed-cli");
    expect(await revokeOAuthConsentAndTokens(
      env.FEED_DB,
      "owner-id",
      consent!.id,
    )).toBe(true);
    await updateApiAccessSettings(env.FEED_DB, {
      enabled: true,
      publicDocsEnabled: false,
    });
    const requestWithRevokedToken = authRequest(`${API_BASE_PATH}feed/`, {
      headers: {authorization: `Bearer ${tokens.access_token}`},
    });
    expect(await decideApiRequest(
      env.FEED_DB,
      requestWithRevokedToken,
      `${API_BASE_PATH}feed/`,
      "built-in",
    )).toBe("unauthorized");

    const createRequest = authRequest("/api/auth/oauth2/create-client", {
      body: JSON.stringify({
        client_name: "Example app",
        redirect_uris: ["https://app.example/callback"],
        scope: "content:read",
        token_endpoint_auth_method: "client_secret_basic",
        type: "web",
      }),
      headers: {"content-type": "application/json", cookie},
      method: "POST",
    });
    const createdResponse = await createMicrofeedAuth(env, createRequest)
      .handler(createRequest);
    expect(createdResponse.ok).toBe(false);
    expect(await createdResponse.text()).not.toContain("client_secret");
  });
});
