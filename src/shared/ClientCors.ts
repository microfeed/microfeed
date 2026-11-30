import {API_BASE_PATH} from "./ApiVersion";

export const OAUTH_MACHINE_PATHS: ReadonlySet<string> = new Set([
  "/api/auth/oauth2/token", "/api/auth/oauth2/revoke", "/api/auth/oauth2/introspect",
]);
const DISCOVERY_PATHS = new Set([
  "/.well-known/microfeed", "/.well-known/oauth-protected-resource/api",
  "/.well-known/oauth-authorization-server/api/auth",
]);

// Dev-only Fetch Metadata exception. These requests still reach the normal
// Bearer/PKCE handlers; account cookies never qualify for this exception.
export function credentialFreeClientRequest(path: string, method: string, hasCookie: boolean): boolean {
  if (hasCookie) return false;
  if (OAUTH_MACHINE_PATHS.has(path)) return method === "POST" || method === "OPTIONS";
  if (DISCOVERY_PATHS.has(path.replace(/\/$/u, ""))) return ["GET", "HEAD", "OPTIONS"].includes(method);
  return path.startsWith(API_BASE_PATH) && ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method);
}
