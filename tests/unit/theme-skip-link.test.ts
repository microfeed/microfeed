import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

import {BUNDLED_THEME_CATALOG} from "@/shared/themes/BundledThemeCatalog";

const root = path.resolve(import.meta.dirname, "../..");

const PAGE_TEMPLATES = [
  "web-feed.mustache",
  "web-item.mustache",
  "web-page.mustache",
  "web-search.mustache",
];

/** Accepts wording variations as long as the destination is named. */
const SKIP_LINK_TEXT = /^skip to (?:the )?main content$/iu;

interface ThemeCase {
  /** Installable package directory, including the generated files. */
  directory: string;
  key: string;
}

const themes: ThemeCase[] = [
  ...BUNDLED_THEME_CATALOG.map(({directory, key}) => ({
    directory: `themes/${directory}`,
    key,
  })),
  // Fork-only and starter packages ship outside the built-in catalog but must
  // carry the same bypass-link contract.
  {directory: "themes/personal", key: "personal"},
  {directory: "packages/theme-kit/assets/starter", key: "starter"},
];

const shellContext = {
  home_page_url: "https://example.test/",
  navigation_pages: [
    {navigation_label: "About", url: "https://example.test/about/"},
  ],
  title: "Example Feed",
};

function pageContext(templateName: string): Record<string, unknown> {
  switch (templateName) {
    case "web-item.mustache":
      return {...shellContext, items: [{title: "An item"}]};
    case "web-page.mustache":
      return {
        ...shellContext,
        page: {content_html: "<p>Body copy.</p>", title: "About"},
      };
    case "web-search.mustache":
      return {...shellContext, search: {query: ""}};
    default:
      return {...shellContext, items: []};
  }
}

async function template(directory: string, name: string): Promise<string> {
  return await readFile(path.join(root, directory, name), "utf8");
}

interface RenderedSkipLink {
  href: string;
  text: string;
  tag: string;
}

/**
 * Returns the bypass link only when it is the first markup in Body start, which
 * is what makes it the first tab stop on the page. Starting the document with
 * the link also proves it sits outside every landmark.
 */
function firstMarkupSkipLink(html: string): RenderedSkipLink {
  const trimmed = html.trimStart();
  const openEnd = trimmed.indexOf(">");
  expect(openEnd, "expected Body start to open with a tag").toBeGreaterThan(0);
  const tag = trimmed.slice(0, openEnd + 1);
  expect(tag.startsWith("<a "), `expected a link, found ${tag}`).toBe(true);

  const closing = trimmed.indexOf("</a>", openEnd);
  expect(closing, "expected a closed bypass link").toBeGreaterThan(openEnd);
  const text = trimmed.slice(openEnd + 1, closing);

  const href = tag.match(/\bhref="([^"]+)"/u)?.[1];
  expect(href, "the bypass link must name its target").toBeDefined();
  return {href: href ?? "", tag, text};
}

function mainLandmark(html: string): string {
  const matches = html.match(/<main\b[^>]*>/gu) ?? [];
  expect(matches, "expected exactly one main landmark").toHaveLength(1);
  return matches[0] ?? "";
}

describe("bundled theme bypass links", () => {
  for (const theme of themes) {
    describe(theme.key, () => {
      it("opens Body start with the bypass link as the first tab stop", async () => {
        const html = Mustache.render(
          await template(theme.directory, "web-body-start.mustache"),
          shellContext,
        );

        const link = firstMarkupSkipLink(html);
        expect(link.href).toMatch(/^#[a-z][\w-]*$/u);
        expect(link.text).toMatch(SKIP_LINK_TEXT);
        // A plain link is not a landmark and carries no second label that
        // would repeat the destination alongside the main heading.
        expect(link.tag).not.toMatch(/\brole=/u);
        expect(link.tag).not.toMatch(/\baria-label=/u);
        expect(html.match(/class="mf-skip-link"/gu)).toHaveLength(1);
      });

      for (const templateName of PAGE_TEMPLATES) {
        it(`renders one bypass link and one main target for ${templateName}`, async () => {
          const [bodyStart, bodyEnd, page] = await Promise.all([
            template(theme.directory, "web-body-start.mustache"),
            template(theme.directory, "web-body-end.mustache"),
            template(theme.directory, templateName),
          ]);
          const pageHtml = Mustache.render(page, pageContext(templateName));
          const main = mainLandmark(pageHtml);
          const renderedStart = Mustache.render(bodyStart, shellContext);
          const link = firstMarkupSkipLink(renderedStart);
          const fragment = link.href.slice(1);

          expect(main).toContain(`id="${fragment}"`);
          expect(main).toContain('tabindex="-1"');
          // The main landmark stays unlabelled, so its own heading is the only
          // announcement when the bypass link moves focus into it.
          expect(main).not.toMatch(/\baria-label(?:ledby)?=/u);

          // Assemble the page the way the public layout does, with the shared
          // Body start and Body end around the page template.
          const document = `${renderedStart}${pageHtml}` +
            `${Mustache.render(bodyEnd, shellContext)}`;
          const links = document.match(
            /<a class="mf-skip-link"[^>]*>/gu,
          ) ?? [];
          const targets = document.match(
            new RegExp(`<main\\b[^>]*id="${fragment}"[^>]*>`, "gu"),
          ) ?? [];

          expect(links, "expected exactly one bypass link per page")
            .toHaveLength(1);
          expect(targets, "expected exactly one main target per page")
            .toHaveLength(1);
          expect(document.indexOf(links[0] ?? ""))
            .toBeLessThan(document.indexOf(targets[0] ?? ""));
        });
      }

      it("ships bypass-link styles that stay out of the layout until focus", async () => {
        const [header, bodyStart] = await Promise.all([
          template(theme.directory, "web-header.mustache"),
          template(theme.directory, "web-body-start.mustache"),
        ]);

        expect(bodyStart).toContain('class="mf-skip-link"');
        // Fixed or absolute positioning reserves no space, so revealing the
        // link cannot shift the page.
        expect(header).toMatch(/\.mf-skip-link\s*\{[^}]*(?:position:\s*(?:fixed|absolute))/u);
        expect(header).toMatch(/\.mf-skip-link:focus\s*\{[^}]*transform:\s*none/u);
        expect(header).toMatch(/\.mf-skip-link:focus\s*\{[^}]*outline:/u);
        // `display: none` would remove the link from the tab order entirely.
        expect(header).not.toMatch(/\.mf-skip-link\s*\{[^}]*display:\s*none/u);
      });
    });
  }
});

describe("installed themes without the target", () => {
  it("leaves the platform with no dependency on the main target", async () => {
    // Installed themes keep their own templates. The platform must not look up
    // or script the target, so a theme published before this change keeps
    // rendering and the fragment link simply resolves to nothing.
    const [layout, search] = await Promise.all([
      readFile(path.join(root, "src/layouts/PublicLayout.astro"), "utf8"),
      readFile(path.join(root, "src/components/public/PublicSearch.astro"), "utf8"),
    ]);

    for (const source of [layout, search]) {
      expect(source).not.toContain("main-content");
    }
  });
});
