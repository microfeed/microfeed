import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

const root = path.resolve(import.meta.dirname, "../..");

const directories = [
  "packages/theme-kit/assets/starter",
  "themes/blog",
  "themes/changelog",
  "themes/curation",
  "themes/default",
  "themes/personal",
  "themes/photo",
  "themes/podcast",
  "themes/video",
];

const context = {search: {query: "needle"}, title: "Search"};

describe("theme search landmarks", () => {
  it.each(directories)(
    "%s wraps its Search page form in the search element",
    async (directory) => {
      const html = Mustache.render(
        await readFile(path.join(root, directory, "web-search.mustache"), "utf8"),
        context,
      );
      const searchStart = html.indexOf("<search");
      const formStart = html.indexOf('<form action="/search/"');
      const formEnd = html.indexOf("</form>", formStart);
      const searchEnd = html.indexOf("</search>", formEnd);

      expect(html).not.toContain('role="search"');
      expect(searchStart).toBeGreaterThanOrEqual(0);
      expect(searchStart).toBeLessThan(formStart);
      expect(formEnd).toBeGreaterThan(formStart);
      expect(searchEnd).toBeGreaterThan(formEnd);

      const form = html.slice(formStart, formEnd);
      expect(form).toContain('method="get"');
      expect(form).toContain('name="q"');
      expect(form).toContain('value="needle"');
      const labelFor = form.match(/<label[^>]*\bfor="([^"]+)"/u)?.[1];
      expect(labelFor).toBeTruthy();
      expect(form).toContain(`id="${labelFor}"`);
      expect(form).toMatch(/<button type="submit">/u);
    },
  );

  it("uses the search element for the default theme navigation search", async () => {
    const html = Mustache.render(
      await readFile(
        path.join(root, "themes/default/web-body-start.mustache"),
        "utf8",
      ),
      {navigation_pages: []},
    );
    const searchStart = html.indexOf('<search class="mf-site-search">');

    expect(html).not.toContain('role="search"');
    expect(searchStart).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("</search>", searchStart)).toBeGreaterThan(searchStart);
  });
});
