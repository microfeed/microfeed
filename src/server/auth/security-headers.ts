import {isAdminPathname} from "@/shared/AdminPath";

/** Browser protections for the dashboard and authentication endpoints. */
export function applyAdminSecurityHeaders(request: Request, response: Response, adminPath: string): Response {
  const url = new URL(request.url);
  if (!isAdminPathname(url.pathname, adminPath) && url.pathname !== "/api/auth" && !url.pathname.startsWith("/api/auth/")) return response;

  const headers = new Headers(response.headers);
  const policy = headers.get("content-security-policy");
  // Theme previews have their own sandbox policy and must remain embeddable
  // inside Admin. Preserve that policy rather than weakening its sandbox.
  const sandboxed = policy?.split(";").some(directive => /^\s*sandbox(?:\s|$)/u.test(directive)) ?? false;
  const ancestors = sandboxed ? url.origin : "'none'";
  // A separate policy intersects with any existing CSP, preserving restrictions
  // such as a preview's sandbox or a stricter existing base-uri.
  headers.append("content-security-policy", [
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    `frame-ancestors ${ancestors}`,
  ].join("; "));
  headers.set("x-frame-options", sandboxed ? "SAMEORIGIN" : "DENY");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  return new Response(response.body, {status: response.status, statusText: response.statusText, headers});
}
