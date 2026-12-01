import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

import {adminDashboardLockedResponse} from "@/server/auth/admin-owner";

const root = path.resolve(import.meta.dirname, "../..");
const COLOR_SCHEME_META = '<meta name="color-scheme" content="light dark"';

interface BootstrapOptions {
  /** Preference already saved in `localStorage`, or null for a first visit. */
  stored?: string | null;
  /** Whether the operating system asks for a dark colour scheme. */
  systemDark: boolean;
}

interface BootstrapResult {
  classes: Set<string>;
  dataset: Record<string, string | undefined>;
  style: Record<string, string | undefined>;
  /** Simulates the operating system switching its preference. */
  setSystemDark(dark: boolean): void;
}

async function readSource(filename: string): Promise<string> {
  return await readFile(path.join(root, filename), "utf8");
}

function inlineScript(source: string, pattern: RegExp): string {
  const match = source.match(pattern);
  if (!match?.[1]) throw new Error("Expected an inline theme script.");
  return match[1];
}

async function adminBootstrapScript(): Promise<string> {
  return inlineScript(
    await readSource("src/components/admin/AdminThemeScript.astro"),
    /<script is:inline>([\s\S]*?)<\/script>/u,
  );
}

/** Runs a pre-paint colour-scheme script against a minimal document stub. */
function runBootstrap(
  script: string,
  {stored = null, systemDark}: BootstrapOptions,
): BootstrapResult {
  const classes = new Set<string>();
  const dataset: Record<string, string | undefined> = {};
  const style: Record<string, string | undefined> = {};
  const listeners: Array<() => void> = [];
  const documentElement = {
    classList: {
      toggle(name: string, force?: boolean): void {
        if (force) classes.add(name);
        else classes.delete(name);
      },
    },
    dataset,
    style,
  };
  const storage = {
    getItem: (key: string): string | null =>
      key === "microfeed-admin-theme" || key === "microfeed-public-theme"
        ? stored
        : null,
  };
  const media = {
    matches: systemDark,
    addEventListener(event: string, listener: () => void): void {
      if (event === "change") listeners.push(listener);
    },
  };
  const windowStub = {
    __microfeedAdminThemeReady: false,
    addEventListener(): void {},
    localStorage: storage,
    matchMedia: () => media,
  };
  const documentStub = {
    addEventListener(): void {},
    documentElement,
  };

  new Function(
    "window",
    "document",
    "localStorage",
    "matchMedia",
    script,
  )(windowStub, documentStub, storage, () => media);

  return {
    classes,
    dataset,
    setSystemDark(dark: boolean): void {
      media.matches = dark;
      for (const listener of listeners) listener();
    },
    style,
  };
}

describe("admin colour-scheme bootstrap", () => {
  it("opens dark for a dark-preferring visitor without a stored choice", async () => {
    const result = runBootstrap(await adminBootstrapScript(), {
      stored: null,
      systemDark: true,
    });

    expect(result.classes.has("dark")).toBe(true);
    expect(result.dataset.adminTheme).toBe("system");
    expect(result.dataset.colorMode).toBe("dark");
    expect(result.style.colorScheme).toBe("dark");
  });

  it("keeps an explicitly stored scheme over the system preference", async () => {
    const script = await adminBootstrapScript();
    const light = runBootstrap(script, {stored: "light", systemDark: true});
    const dark = runBootstrap(script, {stored: "dark", systemDark: false});

    expect(light.classes.has("dark")).toBe(false);
    expect(light.dataset.adminTheme).toBe("light");
    expect(light.style.colorScheme).toBe("light");
    expect(dark.classes.has("dark")).toBe(true);
    expect(dark.dataset.adminTheme).toBe("dark");
    expect(dark.style.colorScheme).toBe("dark");
  });

  it("follows the operating system when it changes in System mode", async () => {
    const result = runBootstrap(await adminBootstrapScript(), {
      stored: null,
      systemDark: false,
    });
    expect(result.classes.has("dark")).toBe(false);

    result.setSystemDark(true);
    expect(result.classes.has("dark")).toBe(true);
    expect(result.style.colorScheme).toBe("dark");

    const explicitLight = runBootstrap(await adminBootstrapScript(), {
      stored: "light",
      systemDark: false,
    });
    explicitLight.setSystemDark(true);
    expect(explicitLight.classes.has("dark")).toBe(false);
  });
});

describe("colour-scheme declaration", () => {
  it("declares both schemes in rendered public headers and admin heads", async () => {
    const [defaultHeader, personalHeader, shell, login] = await Promise.all([
      readSource("themes/default/web-header.mustache"),
      readSource("themes/personal/web-header.mustache"),
      readSource("src/layouts/AdminShell.astro"),
      readSource("src/layouts/AdminLoginShell.astro"),
    ]);

    for (const header of [defaultHeader, personalHeader]) {
      expect(Mustache.render(header, {title: "Example"}))
        .toContain(COLOR_SCHEME_META);
    }

    for (const layout of [shell, login]) {
      const meta = layout.indexOf(COLOR_SCHEME_META);
      expect(meta).toBeGreaterThan(layout.indexOf("<head>"));
      expect(meta).toBeLessThan(layout.indexOf("</head>"));
    }

    const locked = adminDashboardLockedResponse(true);
    expect(await locked.text()).toContain(
      `${COLOR_SCHEME_META}>`,
    );
  });

  it("keeps the pre-paint bootstrap in the document head", async () => {
    const [publicLayout, shell, defaultHeader, personalHeader] =
      await Promise.all([
        readSource("src/layouts/PublicLayout.astro"),
        readSource("src/layouts/AdminShell.astro"),
        readSource("themes/default/web-header.mustache"),
        readSource("themes/personal/web-header.mustache"),
      ]);

    const publicHead = publicLayout.slice(
      publicLayout.indexOf("<head>"),
      publicLayout.indexOf("</head>"),
    );
    expect(publicHead).toContain("sharedHeadHtml");
    expect(publicHead).toContain("headHtml");

    const adminHead = shell.slice(shell.indexOf("<head>"), shell.indexOf("</head>"));
    expect(adminHead).toContain("<AdminThemeScript />");

    // The default theme resolves the scheme inline before the body paints.
    expect(defaultHeader).toContain(
      "document.documentElement.style.colorScheme",
    );
    // The personal theme needs no script: the media query is pre-paint.
    expect(personalHeader).toMatch(
      /@media\s*\(prefers-color-scheme:\s*dark\)/u,
    );
  });
});

function relativeLuminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((offset) => {
      const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

/** WCAG contrast ratio between two `#rrggbb` colours. */
function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  return (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05);
}

const PERSONAL_TOKENS = [
  "accent",
  "background",
  "surface",
  "text",
  "muted",
  "border",
] as const;

type PersonalTokens = Record<(typeof PERSONAL_TOKENS)[number], string>;

function personalTokens(css: string): PersonalTokens {
  const tokens: Partial<PersonalTokens> = {};
  for (const match of css.matchAll(
    /--mf-(accent|background|surface|text|muted|border):\s*(#[0-9a-f]{6})/giu,
  )) {
    tokens[match[1] as keyof PersonalTokens] = match[2];
  }
  for (const token of PERSONAL_TOKENS) {
    if (!tokens[token]) throw new Error(`Missing --mf-${token} in ${css}`);
  }
  return tokens as PersonalTokens;
}

function personalSchemes(
  header: string,
): {dark: PersonalTokens; light: PersonalTokens} {
  const darkIndex = header.search(/@media\s*\(prefers-color-scheme:\s*dark\)/u);
  if (darkIndex < 0) {
    throw new Error("The personal theme declares no dark scheme.");
  }
  return {
    light: personalTokens(header.slice(0, darkIndex)),
    dark: personalTokens(header.slice(darkIndex)),
  };
}

describe("personal theme colour schemes", () => {
  it("derives a darker paper and lighter accent without a toggle or script", async () => {
    const header = await readSource("themes/personal/web-header.mustache");
    const {light, dark} = personalSchemes(header);

    expect(header).toMatch(/color-scheme:\s*light dark/u);
    expect(header).not.toContain("<script");
    expect(relativeLuminance(dark.background))
      .toBeLessThan(relativeLuminance(light.background));
    expect(relativeLuminance(dark.surface))
      .toBeLessThan(relativeLuminance(light.surface));
    expect(relativeLuminance(dark.text))
      .toBeGreaterThan(relativeLuminance(light.text));
    expect(relativeLuminance(dark.accent))
      .toBeGreaterThan(relativeLuminance(light.accent));
  });

  it("meets AA contrast for the accent and button text in both schemes", async () => {
    const header = await readSource("themes/personal/web-header.mustache");
    const {light, dark} = personalSchemes(header);

    // Button fills carry the accent, and their text is the background token.
    expect(header).toMatch(
      /\.mf-contact-submit[^{]*\{[^}]*color:\s*var\(--mf-background\)/u,
    );
    expect(header).toMatch(
      /\.mf-search-control button[^{]*\{[^}]*color:\s*var\(--mf-background\)/u,
    );

    for (const tokens of [light, dark]) {
      expect(contrastRatio(tokens.accent, tokens.background))
        .toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.accent, tokens.surface))
        .toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.background, tokens.accent))
        .toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the RSS stylesheet on the same tokens as the theme", async () => {
    const [header, rss] = await Promise.all([
      readSource("themes/personal/web-header.mustache"),
      readSource("themes/personal/rss-stylesheet.xsl"),
    ]);

    expect(personalSchemes(rss)).toEqual(personalSchemes(header));
  });
});

describe("default theme colour-scheme bootstrap", () => {
  it("opens dark for a dark-preferring visitor and honours a stored choice", async () => {
    const script = inlineScript(
      await readSource("themes/default/web-header.mustache"),
      /<script>([\s\S]*?)<\/script>/u,
    );

    const system = runBootstrap(script, {stored: null, systemDark: true});
    expect(system.classes.has("dark")).toBe(true);
    expect(system.dataset.themePreference).toBe("system");
    expect(system.style.colorScheme).toBe("dark");

    const light = runBootstrap(script, {stored: "light", systemDark: true});
    expect(light.classes.has("dark")).toBe(false);
    expect(light.dataset.themePreference).toBe("light");
    expect(light.style.colorScheme).toBe("light");

    const dark = runBootstrap(script, {stored: "dark", systemDark: false});
    expect(dark.classes.has("dark")).toBe(true);
    expect(dark.dataset.themePreference).toBe("dark");
    expect(dark.style.colorScheme).toBe("dark");
  });
});
