import {describe, expect, it} from "vitest";

import {
  applySecurityHeaders,
  contentSecurityPolicy,
  contentSecurityPolicyReportOnly,
  mergeStaticAssetHeadersFile,
  securityHeaders,
  staticAssetHeadersFileContent,
} from "@/shared/SecurityHeaders";

function directives(policy: string): Map<string, string> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/u);
      return [name ?? "", sources.join(" ")];
    }),
  );
}

describe("baseline security headers", () => {
  it("sends one fixed header set with conventional casing", () => {
    expect(securityHeaders().map(([name]) => name)).toEqual([
      "Content-Security-Policy",
      "Content-Security-Policy-Report-Only",
      "Permissions-Policy",
      "Referrer-Policy",
      "X-Content-Type-Options",
      "X-Frame-Options",
    ]);
    expect(Object.fromEntries(securityHeaders())).toMatchObject({
      "Permissions-Policy": expect.stringContaining("camera=()"),
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
    });
  });

  it("allows first-party and operator code while blocking dangerous sinks", () => {
    const policy = directives(contentSecurityPolicy());

    expect(policy.get("default-src")).toBe("'self'");
    expect(policy.get("script-src")).toContain("'self'");
    expect(policy.get("script-src")).toContain("'unsafe-inline'");
    expect(policy.get("script-src")).toContain("https:");
    expect(policy.get("script-src")).toContain("'wasm-unsafe-eval'");
    expect(policy.get("style-src")).toContain("'unsafe-inline'");
    expect(policy.get("img-src")).toContain("https:");
    expect(policy.get("media-src")).toContain("https:");
    expect(policy.get("connect-src")).toContain("wss:");
    expect(policy.get("object-src")).toBe("'none'");
    expect(policy.get("base-uri")).toBe("'self'");
    expect(policy.get("form-action")).toBe("'self'");
    expect(policy.get("frame-ancestors")).toBe("'self'");
  });

  it("keeps development-only tooling out of the production policy", () => {
    const production = directives(contentSecurityPolicy());
    const development = directives(contentSecurityPolicy({
      development: true,
    }));

    expect(production.get("script-src")).not.toContain("'unsafe-eval'");
    expect(production.get("connect-src")).not.toContain("ws:");
    expect(development.get("script-src")).toContain("'unsafe-eval'");
    expect(development.get("connect-src")).toContain("ws:");
  });

  it("reports a stricter policy that narrows content to first-party sources", () => {
    const enforced = directives(contentSecurityPolicy());
    const reportOnly = directives(contentSecurityPolicyReportOnly());

    expect(reportOnly.get("default-src")).toBe(enforced.get("default-src"));
    expect(reportOnly.get("object-src")).toBe("'none'");
    expect(reportOnly.get("base-uri")).toBe("'self'");
    expect(reportOnly.get("form-action")).toBe("'self'");
    expect(reportOnly.get("script-src")).not.toContain("https:");
    expect(reportOnly.get("script-src")).toContain("'wasm-unsafe-eval'");
    expect(reportOnly.get("img-src")).not.toContain("https:");
    expect(reportOnly.get("img-src")).toContain("blob:");
    expect(reportOnly.get("media-src")).toContain("blob:");
    expect(reportOnly.get("connect-src")).not.toContain("https:");
    expect(reportOnly.get("connect-src")).not.toContain("wss:");
    expect(reportOnly.get("frame-src")).not.toContain("https:");
    expect(reportOnly.get("worker-src")).toContain("blob:");
  });
});

describe("applySecurityHeaders", () => {
  it("keeps a status and body while adding the baseline set", async () => {
    const response = applySecurityHeaders(
      new Response("missing", {status: 404}),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("missing");
    for (const [name, value] of securityHeaders()) {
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
    }
  });

  it("leaves a route-owned content policy and referrer policy untouched", () => {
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
    expect(response.headers.has("content-security-policy-report-only"))
      .toBe(false);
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
  it("writes the same baseline set for static assets", () => {
    const content = staticAssetHeadersFileContent();
    const lines = content.trim().split("\n");

    expect(lines).toContain("/*");
    for (const [name, value] of securityHeaders()) {
      expect(lines).toContain(`  ${name}: ${value}`);
    }
    expect(content.endsWith("\n")).toBe(true);
  });

  it("keeps the adapter's cache rule and never repeats the block", () => {
    const adapterRules = "/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n";
    const once = mergeStaticAssetHeadersFile(adapterRules);
    const twice = mergeStaticAssetHeadersFile(once);

    expect(once.startsWith(adapterRules)).toBe(true);
    expect(once).toContain("Content-Security-Policy:");
    expect(twice).toBe(once);
    expect(twice.match(/Content-Security-Policy:/gu)).toHaveLength(1);
  });
});
