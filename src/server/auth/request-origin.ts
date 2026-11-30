const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const FORM_CONTENT_TYPES = ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"];
const OAUTH_MACHINE_ENDPOINTS = new Set([
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/introspect",
]);

export function isOAuthMachineEndpoint(pathname: string): boolean {return OAUTH_MACHINE_ENDPOINTS.has(pathname);}

// Only these credential-based endpoints may receive cross-origin public-client
// back-channel requests. Never pass browser cookies into the relaxed path.
export function oauthMachineRequest(request: Request): Request {
  if (!isOAuthMachineEndpoint(new URL(request.url).pathname) || request.method !== "POST" || request.headers.has("cookie")) return request;
  const headers = new Headers(request.headers);
  headers.delete("origin");
  headers.delete("sec-fetch-site");
  return new Request(request, {headers});
}

// Preserve Astro's form CSRF guard while permitting credential-free OAuth
// back-channel POSTs from native apps and browser extensions.
export function isForbiddenFormRequest(request: Request, isPrerendered = false): boolean {
  if (isPrerendered || SAFE_METHODS.has(request.method)) return false;
  const type = request.headers.get("content-type");
  if (type !== null && !FORM_CONTENT_TYPES.some(value => type.toLowerCase().includes(value))) return false;
  const url = new URL(request.url);
  if (request.headers.get("origin") === url.origin) return false;
  const machineRequest = request.method === "POST" && OAUTH_MACHINE_ENDPOINTS.has(url.pathname) && !request.headers.has("cookie");
  return !machineRequest;
}
