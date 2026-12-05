import {MICROFEED_OAUTH_CLIENT_ID, OAUTH_ACCESS_TOKEN_PREFIX} from "@/shared/OAuth";
import {oauthScopes} from "./api-apps";

interface OAuthAccessTokenRow {
  clientId: string;
  disabled: number | boolean | null;
  expiresAt: Date | number | string;
  scopes: string | string[];
  resource: string | null;
  apiApproved: number;
  apiEnabled: number;
  apiScopes: string;
  tokenApiRevision: number | null;
  clientApiRevision: number;
  revoked: unknown;
  confirmation: string | null;
}

export interface OAuthAccessGrant {
  clientId: string;
  scopes: ReadonlySet<string>;
  resource: string | null;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return base64Url(new Uint8Array(digest));
}

function timestampMs(value: OAuthAccessTokenRow["expiresAt"]): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") {
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
  }
  return Date.parse(value);
}

function parseScopes(value: OAuthAccessTokenRow["scopes"]): string[] {
  if (Array.isArray(value)) return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every((scope) =>
        typeof scope === "string")
      ? parsed
      : [];
  } catch {
    return value.split(" ").filter(Boolean);
  }
}

export async function verifyOAuthAccessToken(
  database: D1Database,
  credential: string,
  expectedResource?: string,
  allowLegacyResource = true,
): Promise<OAuthAccessGrant | null> {
  if (!credential.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)) return null;
  const rawToken = credential.slice(OAUTH_ACCESS_TOKEN_PREFIX.length);
  if (!rawToken) return null;

  const row = await database.prepare(
    `SELECT
       access_token."clientId" AS "clientId",
       access_token."expiresAt" AS "expiresAt",
       access_token."scopes" AS "scopes",
       access_token."resource" AS "resource",
       access_token."revoked" AS "revoked", access_token."confirmation" AS "confirmation",
       client."disabled" AS "disabled", client.apiApproved, client.apiEnabled, client.apiScopes,
       client.apiRevision AS clientApiRevision, access_token.apiRevision AS tokenApiRevision
     FROM "oauth_access_token" AS access_token
     JOIN "oauth_client" AS client
       ON client."clientId" = access_token."clientId"
     WHERE access_token."token" = ?1
     LIMIT 1`,
  ).bind(await hashToken(rawToken)).first<OAuthAccessTokenRow>();

  // The API currently accepts Bearer tokens, not DPoP proofs. Never treat a
  // sender-constrained token as an unrestricted bearer credential.
  if (!row || row.revoked != null || row.confirmation != null || Boolean(row.disabled) || (!Number.isFinite(timestampMs(row.expiresAt)) || timestampMs(row.expiresAt) <= Date.now())) {
    return null;
  }
  if (row.resource === null ? !allowLegacyResource : row.resource !== expectedResource) return null;
  const apiResource = expectedResource && expectedResource === new URL(expectedResource).origin;
  if (row.resource === null && row.clientId !== MICROFEED_OAUTH_CLIENT_ID) return null;
  if (apiResource && (!row.apiApproved || !row.apiEnabled || parseScopes(row.scopes).some(scope => !oauthScopes(row.apiScopes).includes(scope)))) return null;
  if (apiResource && row.tokenApiRevision !== row.clientApiRevision && !(row.clientId === MICROFEED_OAUTH_CLIENT_ID && row.clientApiRevision === 0 && row.tokenApiRevision === null)) return null;
  return {
    resource: row.resource,
    clientId: row.clientId,
    scopes: new Set(parseScopes(row.scopes)),
  };
}
