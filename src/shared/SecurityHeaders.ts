/**
 * Baseline security headers for every response microfeed serves.
 *
 * One fixed policy set is applied by the Worker middleware to dynamic
 * responses and generated into the static-asset `_headers` file at build time,
 * so public pages, the dashboard, API responses, and static files cannot drift
 * apart.
 *
 * The enforced content policy allows operator-authored custom code, which is a
 * documented product feature, and the media themes can embed. It is deliberately
 * not an injected-script defence: `'unsafe-inline'` and operator-chosen `https:`
 * scripts must keep working. Its value is constraining framing, sniffing,
 * referrer leakage, and capability use, and blocking object embedding, every
 * `<base>` rewrite, and cross-origin form posts. A stricter policy is sent
 * report-only so an operator can see, in the browser console, which third-party
 * sources a tighter policy would break, without a reporting endpoint or a nonce
 * that would break the shared code editor.
 *
 * HSTS is not emitted here: it belongs to the Cloudflare zone, where an operator
 * can add it without locking local or IP-based deployments to HTTPS.
 */

import {replaceResponseHeaders} from "./ResponseHeaders";

export interface SecurityHeaderOptions {
  /**
   * Vite's development server evaluates modules and keeps an HMR socket open
   * that the production policy does not need. The value is explicit so tests
   * can assert both policies.
   */
  development?: boolean;
}

const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "autoplay=(self)",
  "camera=()",
  "clipboard-write=(self)",
  "display-capture=()",
  "encrypted-media=(self)",
  "fullscreen=(self)",
  "geolocation=()",
  "gyroscope=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "publickey-credentials-create=(self)",
  "publickey-credentials-get=(self)",
  "screen-wake-lock=()",
  "serial=()",
  "usb=()",
  "xr-spatial-tracking=()",
].join(", ");

const REFERRER_POLICY = "strict-origin-when-cross-origin";

/**
 * Build one content policy. `thirdParty` adds the operator-chosen `https:` and
 * `wss:` sources the enforced policy allows; omitting it produces the stricter
 * report-only policy from the same directive list.
 */
function contentPolicy(
  thirdParty: boolean,
  options: SecurityHeaderOptions,
): string {
  const development = options.development === true;
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    [
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      thirdParty ? "https:" : "",
      development ? "'unsafe-eval'" : "",
    ].filter(Boolean).join(" "),
    ["style-src 'self' 'unsafe-inline'", thirdParty ? "https:" : ""]
      .filter(Boolean).join(" "),
    ["img-src 'self' data: blob:", thirdParty ? "https:" : ""]
      .filter(Boolean).join(" "),
    ["media-src 'self' data: blob:", thirdParty ? "https:" : ""]
      .filter(Boolean).join(" "),
    ["font-src 'self' data:", thirdParty ? "https:" : ""]
      .filter(Boolean).join(" "),
    [
      "connect-src 'self'",
      thirdParty ? "https: wss:" : "",
      development ? "ws:" : "",
    ].filter(Boolean).join(" "),
    ["frame-src 'self'", thirdParty ? "https:" : ""].filter(Boolean).join(" "),
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

/**
 * The enforced policy. `https:` sources cover operator-chosen analytics,
 * embeds, fonts, and media, including an R2 bucket served from its own domain;
 * `wss:` covers realtime widgets. `'wasm-unsafe-eval'` keeps the AVIF encoder
 * used by the media manager working. Browsers without that token for
 * WebAssembly fall back to uploading the original image format.
 */
export function contentSecurityPolicy(
  options: SecurityHeaderOptions = {},
): string {
  return contentPolicy(true, options);
}

/**
 * The stricter policy reported only. It keeps every first-party source the app
 * itself uses and narrows third-party content to nothing, so a future pass can
 * see which operator-chosen origins a tighter policy would still depend on.
 */
export function contentSecurityPolicyReportOnly(
  options: SecurityHeaderOptions = {},
): string {
  return contentPolicy(false, options);
}

/**
 * The fixed header set every response class carries. Header names use their
 * conventional casing so the same values can be written to `_headers`.
 */
export function securityHeaders(
  options: SecurityHeaderOptions = {},
): Array<readonly [string, string]> {
  return [
    ["Content-Security-Policy", contentSecurityPolicy(options)],
    [
      "Content-Security-Policy-Report-Only",
      contentSecurityPolicyReportOnly(options),
    ],
    ["Permissions-Policy", PERMISSIONS_POLICY],
    ["Referrer-Policy", REFERRER_POLICY],
    ["X-Content-Type-Options", "nosniff"],
    ["X-Frame-Options", "SAMEORIGIN"],
  ];
}

/**
 * Apply the baseline set. A route that sets its own enforced content policy
 * keeps it, because the sandboxed theme preview owns a policy narrower than the
 * baseline; that is a trust assumption for first-party routes, not a strength
 * comparison. The report-only policy is informational, so it is still added:
 * a route that owns an enforced policy has not answered the stricter one.
 */
export function applySecurityHeaders(
  response: Response,
  options: SecurityHeaderOptions = {},
): Response {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  const routeOwnsEnforcedPolicy = headers.has("content-security-policy");
  for (const [name, value] of securityHeaders(options)) {
    const enforcedPolicy = name === "Content-Security-Policy";
    if (enforcedPolicy && routeOwnsEnforcedPolicy) continue;
    if (!headers.has(name)) headers.set(name, value);
  }
  return replaceResponseHeaders(response, headers);
}

/**
 * The `_headers` rules for static assets, which Cloudflare serves without
 * invoking the Worker. `astro.config.ts` appends this block after the adapter
 * writes its own rules for fingerprinted assets.
 */
export const STATIC_ASSET_HEADERS_MARKER =
  "# Baseline security headers for static assets.";

export function staticAssetHeadersFileContent(): string {
  return [
    STATIC_ASSET_HEADERS_MARKER,
    "# Generated from src/shared/SecurityHeaders.ts during the build.",
    "/*",
    ...securityHeaders().map(([name, value]) => `  ${name}: ${value}`),
  ].join("\n") + "\n";
}

/**
 * Append the baseline rules to a `_headers` file the Cloudflare adapter has
 * already written, replacing any block from an earlier run. Repeating a rule
 * would make Cloudflare join the duplicate header values, which breaks a
 * content policy.
 */
export function mergeStaticAssetHeadersFile(existing: string): string {
  const markerIndex = existing.indexOf(STATIC_ASSET_HEADERS_MARKER);
  const preserved = (
    markerIndex === -1 ? existing : existing.slice(0, markerIndex)
  ).trimEnd();
  return `${preserved ? `${preserved}\n` : ""}${
    staticAssetHeadersFileContent()
  }`;
}
