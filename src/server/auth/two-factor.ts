import type {BetterAuthOptions} from "better-auth";
import {createOTP} from "@better-auth/utils/otp";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  sessionMiddleware,
} from "better-auth/api";
import {
  constantTimeEqual,
  generateRandomString,
  symmetricDecrypt,
  symmetricEncrypt,
  type SecretConfig,
} from "better-auth/crypto";
import {twoFactor} from "better-auth/plugins";
import {z} from "zod";

const PERIOD = 30;
const FRESH_SECONDS = 300;

function expiredSetup(): never {
  throw new APIError("BAD_REQUEST", {message: "This setup expired. Start again."});
}

async function recoveryCodes(key: string | SecretConfig) {
  const codes = Array.from({length: 10}, () =>
    [0, 1, 2].map(() => generateRandomString(5, "a-z", "0-9")).join("-")
  );
  return {codes, encrypted: await symmetricEncrypt({key, data: JSON.stringify(codes)})};
}

// Match Better Auth's one-step clock tolerance, retaining only the counter
// so concurrent submissions (even from different browsers) cannot reuse it.
async function matchingStep(secret: string, code: string): Promise<number | null> {
  const current = Math.floor(Date.now() / (PERIOD * 1000));
  const otp = createOTP(secret);
  let match = null;
  for (const step of [current - 1, current, current + 1]) {
    if (constantTimeEqual(await otp.hotp(step), code)) match = step;
  }
  return match;
}

async function claimCode(
  db: D1Database,
  userId: string,
  key: string | SecretConfig,
  code: string,
  purpose: "login" | "settings",
) {
  const factor = await db.prepare("SELECT id, secret FROM auth_two_factor WHERE userId = ?")
    .bind(userId).first<{id: string; secret: string}>();
  if (!factor) throw new APIError("FORBIDDEN", {message: "Two-factor recovery required."});
  const step = await matchingStep(await symmetricDecrypt({key, data: factor.secret}), code);
  const claimed = step !== null && await db.prepare(
    "UPDATE auth_two_factor SET lastStep = ?1 WHERE id = ?2 AND lastStep < ?1",
  ).bind(step, factor.id).run();
  if (!claimed || !claimed.meta.changes) {
    // At session creation Better Auth has already consumed the sign-in challenge.
    throw new APIError("UNAUTHORIZED", {
      code: "CODE_USED",
      message: purpose === "login"
        ? "This code is no longer valid. Go back and sign in again with a new code."
        : "Wait for a new code and try again.",
    });
  }
}

export function twoFactorGuards(db: D1Database): BetterAuthOptions["databaseHooks"] {
  return {
    session: {
      create: {
        // The plugin has already checked the challenge, rate limits and OTP.
        // Claim the time step before any session or OAuth grant can be issued.
        async before(session, ctx) {
          if (ctx?.path === "/two-factor/verify-totp") {
            await claimCode(db, session.userId, ctx.context.secretConfig, ctx.body.code, "login");
          }
        },
      },
    },
    user: {
      update: {
        // Generic profile and admin updates may not change enrollment.
        async before(data) {
          if ("twoFactorEnabled" in data) {
            throw new APIError("FORBIDDEN", {message: "Manage two-factor authentication in Account settings."});
          }
        },
      },
    },
  };
}

function manageFactor(db: D1Database, issuer: string) {
  return createAuthEndpoint("/two-factor/manage", {
    method: "POST",
    use: [sessionMiddleware],
    body: z.object({
      action: z.enum(["setup", "replace", "disable", "regenerate"]),
      password: z.string().min(1).max(128),
    }),
  }, async ctx => {
    ctx.setHeader("Cache-Control", "no-store");
    const {user, session} = ctx.context.session;
    const {action} = ctx.body;
    const key = ctx.context.secretConfig;
    await ctx.context.password.checkPassword(user.id, ctx);
    const factor = await db.prepare(
      `SELECT id, proofSessionId = ?2 AND proofAt > unixepoch() - ?3 AS fresh
       FROM auth_two_factor WHERE userId = ?1`,
    ).bind(user.id, session.id, FRESH_SECONDS).first<{id: string; fresh: number}>();
    if (Boolean(factor) !== Boolean(user.twoFactorEnabled) || (action === "setup") !== !factor) {
      throw new APIError("CONFLICT", {
        message: "Check your two-factor settings. A restored site requires a CLI reset.",
      });
    }
    if (factor && !factor.fresh) {
      throw new APIError("FORBIDDEN", {
        code: "FACTOR_REQUIRED",
        message: "Confirm an authenticator or recovery code first.",
      });
    }

    if (action === "disable" && factor) {
      const [deleted] = await db.batch([
        db.prepare("DELETE FROM auth_two_factor WHERE id = ? AND userId = ?")
          .bind(factor.id, user.id),
        db.prepare("UPDATE auth_user SET twoFactorEnabled = 0 WHERE id = ? AND changes() = 1")
          .bind(user.id),
        db.prepare("DELETE FROM auth_two_factor_setup WHERE userId = ?").bind(user.id),
        clearChallenges(db, user.id),
      ]);
      if (!deleted?.meta.changes) expiredSetup();
      return ctx.json({disabled: true});
    }
    if (action === "regenerate" && factor) {
      const {codes, encrypted} = await recoveryCodes(key);
      const result = await db.prepare(
        "UPDATE auth_two_factor SET backupCodes = ? WHERE id = ? AND userId = ?",
      ).bind(encrypted, factor.id, user.id).run();
      if (!result.meta.changes) expiredSetup();
      return ctx.json({codes});
    }

    const secret = generateRandomString(32);
    const setupId = crypto.randomUUID();
    await db.prepare(
      `INSERT OR REPLACE INTO auth_two_factor_setup
       (id, userId, sessionId, replaces, secret, expiresAt)
       VALUES (?, ?, ?, ?, ?, unixepoch() + 600)`,
    ).bind(setupId, user.id, session.id, factor?.id ?? null,
      await symmetricEncrypt({key, data: secret})).run();
    return ctx.json({setupId, uri: createOTP(secret).url(issuer, user.email)});
  });
}

function clearChallenges(db: D1Database, userId: string) {
  return db.prepare(
    "DELETE FROM auth_verification WHERE identifier LIKE '2fa-%' AND value = ?",
  ).bind(userId);
}

function confirmFactor(db: D1Database) {
  return createAuthEndpoint("/two-factor/confirm", {
    method: "POST",
    use: [sessionMiddleware],
    body: z.object({setupId: z.uuid(), code: z.string().regex(/^\d{6}$/u)}),
  }, async ctx => {
    ctx.setHeader("Cache-Control", "no-store");
    const {session, user} = ctx.context.session;
    const {setupId, code} = ctx.body;
    const key = ctx.context.secretConfig;
    const setup = await db.prepare(
      `SELECT secret FROM auth_two_factor_setup
       WHERE id = ? AND userId = ? AND sessionId = ? AND expiresAt > unixepoch()`,
    ).bind(setupId, user.id, session.id).first<{secret: string}>();
    if (!setup) expiredSetup();
    const step = await matchingStep(await symmetricDecrypt({key, data: setup.secret}), code);
    if (step === null) {
      throw new APIError("BAD_REQUEST", {message: "Enter the current six-digit code from your app."});
    }
    const {codes, encrypted} = await recoveryCodes(key);
    // Compare the pending and active enrollment in the same D1 transaction.
    const [saved] = await db.batch([
      db.prepare(
        `INSERT OR REPLACE INTO auth_two_factor
         (id, userId, secret, backupCodes, lastStep, proofSessionId, proofAt)
         SELECT id, userId, secret, ?1, ?2, sessionId, unixepoch()
         FROM auth_two_factor_setup
         WHERE id = ?3 AND userId = ?4 AND sessionId = ?5 AND expiresAt > unixepoch()
           AND replaces IS (SELECT id FROM auth_two_factor WHERE userId = ?4)`,
      ).bind(encrypted, step, setupId, user.id, session.id),
      db.prepare(
        `UPDATE auth_user SET twoFactorEnabled = 1 WHERE id = ?1
         AND EXISTS (SELECT 1 FROM auth_two_factor WHERE id = ?2 AND userId = ?1)`,
      ).bind(user.id, setupId),
      db.prepare("DELETE FROM auth_two_factor_setup WHERE id = ?").bind(setupId),
      clearChallenges(db, user.id),
    ]);
    if (!saved?.meta.changes) expiredSetup();
    return ctx.json({codes});
  });
}

export function passwordTwoFactor(db: D1Database, hostname: string) {
  const plugin = twoFactor({twoFactorTable: "auth_two_factor", totpOptions: {period: PERIOD}});
  const verifiesCode = (ctx: {path?: string}) =>
    ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code";

  return {
    ...plugin,
    // Expose only verification plus our session-bound management flow.
    // The default management endpoints would permit password-only changes.
    endpoints: {
      verifyTOTP: plugin.endpoints.verifyTOTP,
      verifyBackupCode: plugin.endpoints.verifyBackupCode,
      manageFactor: manageFactor(db, `microfeed (${hostname})`),
      confirmFactor: confirmFactor(db),
    },
    hooks: {
      before: [{
        matcher: verifiesCode,
        handler: createAuthMiddleware(async ctx => {
          if (ctx.body.trustDevice || ctx.body.disableSession) {
            throw new APIError("BAD_REQUEST", {message: "A code is required on every password login."});
          }
        }),
      }],
      after: [
        ...plugin.hooks.after,
        {
          matcher: verifiesCode,
          handler: createAuthMiddleware(async ctx => {
            const result = ctx.context.returned as {token?: string} | undefined;
            const verified = ctx.context.newSession ?? ctx.context.session;
            if (!verified || !result?.token || result.token !== verified.session.token) return;
            // A signed-in owner can also verify a fresh code for settings.
            // That path reuses its session and never runs the creation hook.
            if (!ctx.context.newSession && ctx.path === "/two-factor/verify-totp") {
              await claimCode(db, verified.user.id, ctx.context.secretConfig, ctx.body.code, "settings");
            }
            await db.prepare(
              "UPDATE auth_two_factor SET proofSessionId = ?, proofAt = unixepoch() WHERE userId = ?",
            ).bind(verified.session.id, verified.user.id).run();
          }),
        },
      ],
    },
  };
}
