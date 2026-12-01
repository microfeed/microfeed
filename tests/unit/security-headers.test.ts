import {describe, expect, it} from "vitest";

import {
  applySecurityHeaders,
  contentSecurityPolicy,
  contentSecurityPolicyReportOnly,
  mergeStaticAssetHeadersFile,
  securityHeaders,
  staticAssetHeadersFileContent,
} from "@/shared/SecurityHeaders";

/**
 * The fixed contract, written out rather than derived from the module under
 * test: dropping or weakening a directive must fail here even though the
 * implementation generates both the response headers and the `_headers` file.
 */
const PRODUCTION_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https:; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'",
  "Content-Security-Policy-Report-Only":
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; manifest-src 'self'",
  "Permissions-Policy":
    "accelerometer=(), autoplay=(self), camera=(), clipboard-write=(self), display-capture=(), encrypted-media=(self), fullscreen=(self), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-create=(self), publickey-credentials-get=(self), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
};

const DEVELOPMENT_CONTENT_POLICY =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https: 'unsafe-eval'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss: ws:; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'";

const DEVELOPMENT_CONTENT_POLICY_REPORT_ONLY =
  "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws:; frame-src 'self'; worker-src 'self' blob:; manifest-src 'self'";

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/u);
      return [name ?? "", sources.join(" ")];
    }),
  );
}

describe("baseline security headers", () => {
  it("sends exactly the fixed production header set", () => {
    expect(Object.fromEntries(securityHeaders())).toEqual(PRODUCTION_HEADERS);
  });

  it("adds development-only sources without widening production", () => {
    expect(contentSecurityPolicy({development: true}))
      .toBe(DEVELOPMENT_CONTENT_POLICY);
    expect(contentSecurityPolicyReportOnly({development: true}))
      .toBe(DEVELOPMENT_CONTENT_POLICY_REPORT_ONLY);
  });

  it("enforces framing, sniffing, referrer, and capability limits", () => {
    const policy = directives(contentSecurityPolicy());

    expect(policy.get("frame-ancestors")).toBe("'self'");
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("base-uri")).toBe("'none'");
    expect(policy.get("form-action")).toBe("'self'");
    expect(securityHeaders()).toContainEqual([
      "X-Content-Type-Options",
      "nosniff",
    ]);
    expect(securityHeaders()).toContainEqual([
      "Referrer-Policy",
      "strict-origin-when-cross-origin",
    ]);
    expect(securityHeaders()).toContainEqual([
      "Permissions-Policy",
      expect.stringContaining("camera=()"),
    ]);
  });

  it("reports a stricter policy that narrows content to first-party sources", () => {
    const enforced = directives(contentSecurityPolicy());
    const reportOnly = directives(contentSecurityPolicyReportOnly());

    for (const directive of [
      "default-src",
      "base-uri",
      "object-src",
      "frame-ancestors",
      "form-action",
      "worker-src",
      "manifest-src",
    ]) {
      expect(reportOnly.get(directive)).toBe(enforced.get(directive));
    }
    expect(reportOnly.get("script-src")).not.toContain("https:");
    expect(reportOnly.get("style-src")).not.toContain("https:");
    expect(reportOnly.get("img-src")).not.toContain("https:");
    expect(reportOnly.get("connect-src")).not.toContain("https:");
    expect(reportOnly.get("connect-src")).not.toContain("wss:");
    expect(reportOnly.get("frame-src")).not.toContain("https:");
  });
});

describe("applySecurityHeaders", () => {
  it("keeps a status and body while adding the baseline set", async () => {
    const response = applySecurityHeaders(
      new Response("missing", {status: 404}),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("missing");
    for (const [name, value] of Object.entries(PRODUCTION_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });

  it("carries the baseline set on bodyless statuses", () => {
    for (const status of [204, 304]) {
      const response = applySecurityHeaders(
        new Response(null, {status}),
      );

      expect(response.status).toBe(status);
      expect(response.body).toBeNull();
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-security-policy"))
        .toContain("default-src 'self'");
      expect(response.headers.get("content-security-policy-report-only"))
        .toContain("default-src 'self'");
    }
  });

  it("leaves a route-owned enforced policy and referrer policy untouched", () => {
    const previewPolicy = "sandbox allow-scripts; default-src 'self'";
    const response = applySecurityHeaders(new Response("preview", {
      headers: {
        "content-security-policy": previewPolicy,
        "referrer-policy": "no-referrer",
      },
    }));

    expect(response.headers.get("content-security-policy")).toBe(
      previewPolicy,
    );
    expect(response.headers.get("content-security-policy-report-only")).toBe(
      PRODUCTION_HEADERS["Content-Security-Policy-Report-Only"],
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("does not override a stronger header a route already set", () => {
    const response = applySecurityHeaders(new Response("ok", {
      headers: {"x-frame-options": "DENY"},
    }));

    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
  });
});

describe("static asset header rules", () => {
  it("writes the fixed header set for static assets", () => {
    const content = staticAssetHeadersFileContent();
    const lines = content.trim().split("\n");

    expect(lines.slice(0, 3)).toEqual([
      "# Baseline security headers for static assets.",
      "# Generated from src/shared/SecurityHeaders.ts during the build.",
      "/*",
    ]);
    for (const [name, value] of Object.entries(PRODUCTION_HEADERS)) {
      expect(lines).toContain(`  ${name}: ${value}`);
    }
    expect(lines).toHaveLength(3 + Object.keys(PRODUCTION_HEADERS).length);
    expect(content.endsWith("\n")).toBe(true);
  });

  it("keeps the adapter's cache rule and never repeats the block", () => {
    const adapterRules = "/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n";
    const once = mergeStaticAssetHeadersFile(adapterRules);
    const twice = mergeStaticAssetHeadersFile(once);

    expect(once.startsWith(adapterRules)).toBe(true);
    expect(once).toBe(`${adapterRules}${staticAssetHeadersFileContent()}`);
    expect(twice).toBe(once);
    expect(twice.match(/Content-Security-Policy:/gu)).toHaveLength(1);
  });
});
