import {describe, expect, it, vi} from "vitest";

import {
  assertSupportedNodeVersion,
  deploySiteCommand,
  isPendingPasswordSetupError,
  newSiteSummary,
  nodeVersionIsSupported,
  parseGitStatusPaths,
  readinessChecklist,
  securitySensitiveChanges,
  validateCustomHostname,
  type DeploymentReadiness,
} from "../../../manage-cli/deploy-site";
import type {CommandRunner} from "../../../manage-cli/types";

function readiness(
  overrides: Partial<DeploymentReadiness> = {},
): DeploymentReadiness {
  return {
    accountSelected: true,
    administratorLogin: "active",
    cloudflareAuthorized: true,
    localReady: true,
    mediaStorage: "ready",
    publicSiteVerified: true,
    siteChoicesConfirmed: true,
    siteDeployed: true,
    webAddress: "free",
    ...overrides,
  };
}

describe("one-command deployment prerequisites", () => {
  it("accepts the documented Node.js floor and newer releases", () => {
    expect(nodeVersionIsSupported("22.12.0")).toBe(true);
    expect(nodeVersionIsSupported("v24.1.0")).toBe(true);
    expect(nodeVersionIsSupported("23.0.0")).toBe(true);
  });

  it("rejects older or malformed Node.js versions", () => {
    expect(nodeVersionIsSupported("22.11.9")).toBe(false);
    expect(nodeVersionIsSupported("20.19.0")).toBe(false);
    expect(nodeVersionIsSupported("not-a-version")).toBe(false);
    expect(() => assertSupportedNodeVersion("22.11.9")).toThrow(
      "needs Node.js 22.12 or newer",
    );
    expect(() => assertSupportedNodeVersion("22.11.9")).toThrow(
      "No Cloudflare resources were changed",
    );
    expect(() => assertSupportedNodeVersion("22.12.0")).not.toThrow();
  });

  it("reads changed paths from git status output", () => {
    expect(parseGitStatusPaths([
      " M package.json",
      "?? manage-cli/deploy-site.ts",
      "R  docs/old.md -> docs/new.md",
      " M \"themes/personal theme/site.css\"",
      "",
    ].join("\n"))).toEqual([
      "package.json",
      "manage-cli/deploy-site.ts",
      "docs/new.md",
      "themes/personal theme/site.css",
    ]);
  });

  it("names only the files that deployment executes or trusts", () => {
    const sensitive = securitySensitiveChanges([
      "package.json",
      "yarn.lock",
      "manage-cli/index.ts",
      "wrangler.jsonc",
      ".agents/skills/deploy-microfeed/SKILL.md",
      ".github/workflows/create-or-update-microfeed.yml",
      "src/pages/index.astro",
      "themes/personal/site.css",
    ]);

    expect(sensitive).toEqual([
      "package.json",
      "yarn.lock",
      "manage-cli/index.ts",
      "wrangler.jsonc",
      ".agents/skills/deploy-microfeed/SKILL.md",
      ".github/workflows/create-or-update-microfeed.yml",
    ]);
  });
});

describe("one-command deployment choices", () => {
  it("accepts a full custom domain and rejects URLs or bare names", () => {
    expect(validateCustomHostname("feed.example.com")).toBeUndefined();
    expect(validateCustomHostname("Feed.Example.COM")).toBeUndefined();
    expect(validateCustomHostname("https://feed.example.com")).toContain(
      "Use only the web address",
    );
    expect(validateCustomHostname("feed")).toContain("full domain name");
    expect(validateCustomHostname("")).toContain("A web address is required");
  });

  it("shows the documented default resource names for a new site", () => {
    const summary = newSiteSummary({
      administratorEmail: "owner@example.com",
      customHostname: null,
      instanceName: "personal-feed",
      siteName: "personal-feed",
    });

    expect(summary).toContain("Content database (D1): personal-feed-db");
    expect(summary).toContain("Media storage (R2): personal-feed-media");
    expect(summary).toContain("Dashboard path: /admin");
    expect(summary).toContain("your free personal-feed.workers.dev address");
  });

  it("records a custom web address when one was chosen", () => {
    expect(newSiteSummary({
      administratorEmail: "owner@example.com",
      customHostname: "feed.example.com",
      instanceName: "personal-feed",
      siteName: "personal-feed",
    })).toContain("Web address: https://feed.example.com");
  });
});

describe("deployment readiness report", () => {
  it("marks every applicable step complete for a finished deployment", () => {
    const lines = readinessChecklist(readiness());

    expect(lines).toHaveLength(9);
    expect(lines.every((line) => line.startsWith("✅"))).toBe(true);
  });

  it("never claims a pending password, media, or address step is complete", () => {
    const lines = readinessChecklist(readiness({
      administratorLogin: "pending",
      mediaStorage: "pending",
      publicSiteVerified: false,
      siteDeployed: false,
      webAddress: "pending",
    })).join("\n");

    expect(lines).toContain("⬜ Administrator password is not created yet");
    expect(lines).toContain("⬜ Media storage is pending Cloudflare activation");
    expect(lines).toContain("⬜ Public site is verified");
    expect(lines).toContain("⬜ Site and content database are deployed");
    expect(lines).toContain("⬜ Web address choice is pending");
  });

  it("distinguishes deliberately disabled media storage from pending media", () => {
    expect(readinessChecklist(readiness({mediaStorage: "disabled"}))).toContain(
      "✅ Media storage is explicitly disabled",
    );
  });

  it("treats the pending-password status result as healthy, not failed", () => {
    expect(isPendingPasswordSetupError(
      "Deployment is healthy and the dashboard is safely locked. Open the " +
        "one-time link printed during initialization to create the password.",
    )).toBe(true);
    expect(isPendingPasswordSetupError(
      "Deployment is healthy and the dashboard is safely locked, but a " +
        "usable password link is missing.",
    )).toBe(true);
    expect(isPendingPasswordSetupError(
      "One or more required Cloudflare resources are missing.",
    )).toBe(false);
    expect(isPendingPasswordSetupError(
      "Deployment is reachable, but the dashboard was not safely locked",
    )).toBe(false);
  });
});

describe("one-command deployment guardrails", () => {
  it("rejects preview and local targets before touching Cloudflare", async () => {
    const runner = vi.fn<CommandRunner>();

    await expect(deploySiteCommand({preview: true}, runner)).rejects.toThrow(
      "prepares the production site in one guided run",
    );
    await expect(deploySiteCommand({local: true}, runner)).rejects.toThrow(
      "prepares the production site in one guided run",
    );
    expect(runner).not.toHaveBeenCalled();
  });

  it("refuses an uncommitted working tree under --yes", async () => {
    const runner = vi.fn<CommandRunner>(async () => ({
      exitCode: 0,
      stderr: "",
      stdout: " M manage-cli/deploy-site.ts\n M package.json\n",
    }));

    await expect(deploySiteCommand({
      "skip-install": true,
      yes: true,
    }, runner)).rejects.toThrow("uncommitted changes");

    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0]?.[0]).toBe("git");
  });

  it("continues when the working tree is clean", async () => {
    const calls: string[] = [];
    const runner = vi.fn<CommandRunner>(async (executable) => {
      calls.push(executable);
      if (executable === "git") {
        return {exitCode: 0, stderr: "", stdout: ""};
      }
      throw new Error("stop after the working-tree review");
    });

    await expect(deploySiteCommand({
      "skip-install": true,
      yes: true,
    }, runner)).rejects.toThrow("stop after the working-tree review");

    expect(calls[0]).toBe("git");
    expect(calls.length).toBeGreaterThan(1);
  });
});
