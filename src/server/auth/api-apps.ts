import {approvedApiAppSchema, type ApprovedApiApp} from "@/shared/ApiApps";
import {MICROFEED_OAUTH_CLIENT_ID, OAUTH_SCOPES} from "@/shared/OAuth";

interface AppRow {clientId: string; name: string; type: ApprovedApiApp["type"]; redirectUris: string; apiScopes: string; apiEnabled: number; disabled: number; apiRevision: number}
export function oauthScopes(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((x): x is string => typeof x === "string");
  if (typeof value !== "string") return [];
  try {return oauthScopes(JSON.parse(value));} catch {return value.split(" ").filter(Boolean);}
}
export async function approvedApiApp(database: D1Database, clientId: string): Promise<(ApprovedApiApp & {revision: number}) | null> {
  const row = await database.prepare("SELECT clientId, name, type, redirectUris, apiScopes, apiEnabled, disabled, apiRevision FROM oauth_client WHERE clientId = ? AND apiApproved = 1")
    .bind(clientId).first<AppRow>();
  return row ? {clientId: row.clientId, name: row.name, type: row.type, redirectUris: oauthScopes(row.redirectUris), scopes: oauthScopes(row.apiScopes) as ApprovedApiApp["scopes"], enabled: Boolean(row.apiEnabled) && !row.disabled, revision: row.apiRevision} : null;
}
export async function listApprovedApiApps(database: D1Database): Promise<ApprovedApiApp[]> {
  const rows = await database.prepare("SELECT clientId, name, type, redirectUris, apiScopes, apiEnabled, disabled FROM oauth_client WHERE apiApproved = 1 AND clientId != ? ORDER BY name, clientId").bind(MICROFEED_OAUTH_CLIENT_ID).all<AppRow>();
  return rows.results.map(row => ({clientId: row.clientId, name: row.name, type: row.type, redirectUris: oauthScopes(row.redirectUris), scopes: oauthScopes(row.apiScopes) as ApprovedApiApp["scopes"], enabled: Boolean(row.apiEnabled) && !row.disabled}));
}
export class ApiAppError extends Error {constructor(message: string, public status = 400) {super(message);}}

// Internal policy administration for future client support. There is currently
// no dashboard form or HTTP endpoint for custom API app registration.
export async function saveApprovedApiApp(database: D1Database, origin: string, input: unknown, creating: boolean): Promise<ApprovedApiApp> {
  const parsed = approvedApiAppSchema.safeParse(input);
  if (!parsed.success) throw new ApiAppError(parsed.error.issues[0]?.message ?? "Check the app registration.");
  const app = {...parsed.data, redirectUris: [...new Set(parsed.data.redirectUris)], scopes: [...new Set(parsed.data.scopes)]};
  if (app.clientId === MICROFEED_OAUTH_CLIENT_ID) throw new ApiAppError("The CLI registration is managed by microfeed.");
  const existing = await database.prepare("SELECT apiApproved FROM oauth_client WHERE clientId = ?").bind(app.clientId).first<{apiApproved: number}>();
  if (creating ? existing !== null : !existing?.apiApproved) throw new ApiAppError(creating ? "That client ID is already registered. Choose another ID." : "Approved API app not found.", creating ? 409 : 404);
  const common = [app.name, app.type, app.type === "native" ? "native" : "web", JSON.stringify(app.redirectUris), Number(app.enabled), JSON.stringify(app.scopes)];
  const mutation = creating
    ? database.prepare(`INSERT INTO oauth_client (name, type, applicationType, redirectUris, apiEnabled, apiScopes, id, clientId,
        scopes, public, requirePKCE, skipConsent, disabled, apiApproved, tokenEndpointAuthMethod, grantTypes, responseTypes, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 0, 1, 'none', '["authorization_code","refresh_token"]', '["code"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .bind(...common, app.clientId, app.clientId, JSON.stringify(Object.values(OAUTH_SCOPES)))
    : database.prepare(`UPDATE oauth_client SET name = ?, type = ?, applicationType = ?, redirectUris = ?, apiEnabled = ?, apiScopes = ?, apiRevision = apiRevision + 1, updatedAt = CURRENT_TIMESTAMP
        WHERE clientId = ? AND apiApproved = 1`).bind(...common, app.clientId);
  // Invalidate only API grants and pending API codes. MCP grants keep their audience.
  await database.batch([
    mutation,
    database.prepare("DELETE FROM oauth_access_token WHERE clientId = ? AND resource = ?").bind(app.clientId, origin),
    database.prepare("DELETE FROM oauth_refresh_token WHERE clientId = ? AND resource = ?").bind(app.clientId, origin),
    database.prepare(`DELETE FROM auth_verification WHERE json_valid(value)
      AND json_extract(value, '$.query.client_id') = ? AND json_extract(value, '$.query.resource') = ?`).bind(app.clientId, origin),
  ]);
  return app;
}

export async function apiAuthorizationPolicy(database: D1Database, origin: string, query: URLSearchParams): Promise<(ApprovedApiApp & {revision: number}) | null> {
  const clientId = query.get("client_id") ?? "";
  const app = await approvedApiApp(database, clientId);
  const allowed = Boolean(app?.enabled && query.get("resource") === origin &&
    (!query.has("api_revision") || Number(query.get("api_revision")) === app.revision) &&
    query.get("scope") &&
    app.redirectUris.includes(query.get("redirect_uri") ?? "") &&
    query.get("code_challenge_method") === "S256" && /^[A-Za-z0-9_-]{43}$/u.test(query.get("code_challenge") ?? "") &&
    oauthScopes(query.get("scope")).every(scope => app.scopes.includes(scope as ApprovedApiApp["scopes"][number])));
  return allowed ? app : null;
}
export async function apiAuthorizationAllowed(database: D1Database, origin: string, query: URLSearchParams): Promise<boolean> {
  return Boolean(await apiAuthorizationPolicy(database, origin, query));
}
