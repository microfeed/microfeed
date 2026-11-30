import {isIntegrationApiPath} from "@/server/api/access";
import {isOAuthMachineEndpoint} from "./request-origin";

export function publicClientCorsPath(path: string): boolean {
  return isOAuthMachineEndpoint(path) || isIntegrationApiPath(path) ||
    ["/.well-known/microfeed", "/.well-known/oauth-protected-resource/api", "/.well-known/oauth-authorization-server/api/auth"].includes(path.replace(/\/$/u, ""));
}
export function publicClientCors(response: Response): Response {
  const headers = new Headers(response.headers);
  // Only bearer/PKCE endpoints; login, consent and admin cookie routes stay private.
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
  headers.set("access-control-allow-headers", "Authorization, Content-Type, Idempotency-Key, Microfeed-Causation-Id, Microfeed-Correlation-Id");
  headers.set("access-control-expose-headers", "WWW-Authenticate, Idempotency-Replayed");
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}
