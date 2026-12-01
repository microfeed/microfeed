import {readFile} from "node:fs/promises";
import path from "node:path";

import Mustache from "mustache";
import {describe, expect, it} from "vitest";

const root = path.resolve(import.meta.dirname, "../..");

const iconUrl = "https://example.test/icon.png";
const coverUrl = "https://example.test/cover.jpg";
const attachmentUrl = "https://example.test/attachment.jpg";
const videoUrl = "https://example.test/clip.mp4";

interface ThemeCase {
  /** Feed images that must wait for the reader to reach them. */
  deferredFeedImages: string[];
  /** Item images that must wait for the reader to reach them. */
  deferredItemImages: string[];
  directory: string;
  /** Feed images that must load eagerly with high priority. */
  feedPriority: string[];
  /** Item images that must load eagerly with high priority. */
  itemPriority: string[];
  key: string;
  /** Rules that reserve space for the theme's media boxes. */
  reservedSpace: RegExp[];
  /** Stylesheet that reserves space for the theme's media. */
  stylesheet: string;
}

const themes: ThemeCase[] = [{
  deferredFeedImages: [],
  deferredItemImages: [coverUrl],
  directory: "themes/default",
  feedPriority: [iconUrl],
  itemPriority: [attachmentUrl],
  key: "default",
  reservedSpace: [
    /\.mf-rich-content img\s*\{[^}]*max-height/u,
    /\.img-lg\s*\{[^}]*aspect-ratio:\s*1/u,
    /\.mf-item-cover\s*\{[^}]*aspect-ratio:\s*1/u,
    /\.mf-media-frame\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/u,
  ],
  stylesheet: "themes/default/src/theme.css",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [attachmentUrl],
  directory: "themes/personal",
  feedPriority: [coverUrl],
  itemPriority: [coverUrl],
  key: "personal",
  reservedSpace: [
    /\.mf-rich-content img\s*\{[^}]*max-height/u,
    /\.mf-feed-cover img\s*\{[^}]*aspect-ratio:\s*1/u,
    /\.mf-item-cover img\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/u,
    /\.mf-player video\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/u,
  ],
  stylesheet: "themes/personal/web-header.mustache",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [attachmentUrl],
  directory: "themes/blog",
  feedPriority: [coverUrl],
  itemPriority: [coverUrl],
  key: "blog",
  reservedSpace: [
    /\.blog-rich-content img\s*\{[^}]*max-height/u,
    /\.blog-card-image img\s*\{[^}]*aspect-ratio/u,
    /\.blog-story-figure img\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/u,
    /\.blog-story-body video\s*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/blog/src/theme.css",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [],
  directory: "themes/changelog",
  feedPriority: [coverUrl],
  itemPriority: [coverUrl],
  key: "changelog",
  reservedSpace: [
    /\.chg-prose img\s*\{[^}]*max-height/u,
    /\.chg-visual\s*\{[^}]*aspect-ratio/u,
    /\.chg-feature\s*\{[^}]*aspect-ratio/u,
    /\.chg-prose video\s*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/changelog/src/theme.css",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [],
  directory: "themes/curation",
  feedPriority: [coverUrl],
  itemPriority: [coverUrl],
  key: "curation",
  reservedSpace: [
    /\.dig-prose img\s*\{[^}]*max-height/u,
    /\.dig-thumb\s*\{[^}]*aspect-ratio/u,
    /\.dig-feature\s*\{[^}]*aspect-ratio/u,
    /\.dig-prose video\s*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/curation/src/theme.css",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [],
  directory: "themes/photo",
  feedPriority: [coverUrl],
  itemPriority: [attachmentUrl],
  key: "photo",
  reservedSpace: [
    /\.photo-rich-content img\s*\{[^}]*max-height/u,
    /\.photo-grid\s*\{[^}]*grid-auto-rows/u,
    /\.photo-item-media img[^{]*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/photo/src/theme.css",
}, {
  deferredFeedImages: [coverUrl, "https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [attachmentUrl],
  directory: "themes/podcast",
  feedPriority: [iconUrl],
  itemPriority: [coverUrl],
  key: "podcast",
  reservedSpace: [
    /\.pod-rich-content img\s*\{[^}]*max-height/u,
    /\.pod-cover\s*\{[^}]*aspect-ratio:\s*1/u,
    /\.pod-episode-art\s*\{[^}]*aspect-ratio/u,
    /\.pod-item-art img\s*\{[^}]*aspect-ratio/u,
    /\.pod-feature-video\s*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/podcast/src/theme.css",
}, {
  deferredFeedImages: ["https://example.test/second.jpg", "https://example.test/third.jpg"],
  deferredItemImages: [],
  directory: "themes/video",
  feedPriority: [coverUrl],
  itemPriority: [coverUrl],
  key: "video",
  reservedSpace: [
    /\.vid-prose img\s*\{[^}]*max-height/u,
    /\.vid-poster\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/u,
    /\.vid-theater\s*\{[^}]*aspect-ratio/u,
  ],
  stylesheet: "themes/video/src/theme.css",
}];

function feedItem(
  index: number,
  url: string,
): Record<string, unknown> {
  return {
    _microfeed: {
      date_published_short: "Aug 1, 2026",
      ...(index === 0 ? {is_first_image: true} : {}),
      web_url: `https://example.test/i/${index}/`,
    },
    content_text: `Summary ${index}`,
    id: `item-${index}`,
    image: url,
    title: `Story ${index}`,
  };
}

function feedContext(): Record<string, unknown> {
  return {
    _microfeed: {subscribe_methods: []},
    authors: [{name: "Writer"}],
    description: "<p>An example feed.</p>",
    icon: iconUrl,
    items: [
      feedItem(0, coverUrl),
      feedItem(1, "https://example.test/second.jpg"),
      feedItem(2, "https://example.test/third.jpg"),
    ],
    title: "Example Feed",
  };
}

function itemContext(
  microfeed: Record<string, unknown>,
  attachment: {mime_type: string; url: string},
): Record<string, unknown> {
  return {
    _microfeed: {subscribe_methods: []},
    icon: iconUrl,
    items: [{
      _microfeed: {
        date_published_short: "Aug 1, 2026",
        is_first_image: true,
        web_url: "https://example.test/i/item/",
        ...microfeed,
      },
      attachments: [attachment],
      content_html: "<p>Body copy.</p>",
      id: "item",
      image: coverUrl,
      title: "Item title",
    }],
    title: "Example Feed",
  };
}

async function template(directory: string, name: string): Promise<string> {
  return await readFile(path.join(root, directory, name), "utf8");
}

function images(html: string): string[] {
  return html.match(/<img\b[^>]*>/gu) ?? [];
}

function escaped(url: string): string {
  return Mustache.escape(url);
}

function imageFor(html: string, url: string): string {
  const matches = images(html).filter((tag) =>
    tag.includes(`src="${escaped(url)}"`)
  );
  expect(matches, `expected one image for ${url}`).toHaveLength(1);
  return matches[0] ?? "";
}

function expectPrioritised(tag: string): void {
  expect(tag).toContain('loading="eager"');
  expect(tag).toContain('fetchpriority="high"');
}

function expectDeferred(tag: string): void {
  expect(tag).toContain('loading="lazy"');
  expect(tag).not.toContain("fetchpriority");
}

describe("bundled theme image priority", () => {
  for (const theme of themes) {
    it(`loads one feed image eagerly and defers the rest on ${theme.key}`, async () => {
      const html = Mustache.render(
        await template(theme.directory, "web-feed.mustache"),
        feedContext(),
      );

      const prioritised = images(html).filter((tag) =>
        tag.includes('fetchpriority="high"')
      );
      expect(prioritised).toHaveLength(1);
      for (const url of theme.feedPriority) {
        expectPrioritised(imageFor(html, url));
      }
      for (const url of theme.deferredFeedImages) {
        expectDeferred(imageFor(html, url));
      }
    });

    it(`describes every feed image on ${theme.key}`, async () => {
      const html = Mustache.render(
        await template(theme.directory, "web-feed.mustache"),
        feedContext(),
      );
      const tags = images(html);
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag).toMatch(/\balt="[^"]*"/u);
      }
    });

    it(`prioritises the item hero and defers later media on ${theme.key}`, async () => {
      const html = Mustache.render(
        await template(theme.directory, "web-item.mustache"),
        itemContext({is_image: true}, {
          mime_type: "image/jpeg",
          url: attachmentUrl,
        }),
      );

      const prioritised = images(html).filter((tag) =>
        tag.includes('fetchpriority="high"')
      );
      expect(prioritised).toHaveLength(1);
      for (const url of theme.itemPriority) {
        expectPrioritised(imageFor(html, url));
      }
      for (const url of theme.deferredItemImages) {
        expectDeferred(imageFor(html, url));
      }
      for (const tag of images(html)) {
        expect(tag).toMatch(/\balt="[^"]*"/u);
      }
    });

    it(`gives the item video a poster from the cover on ${theme.key}`, async () => {
      const html = Mustache.render(
        await template(theme.directory, "web-item.mustache"),
        itemContext({is_video: true}, {
          mime_type: "video/mp4",
          url: videoUrl,
        }),
      );

      expect(html).toContain(`poster="${escaped(coverUrl)}"`);
      expect(html).toContain('preload="metadata"');
    });

    it(`reserves space for ${theme.key} media and drops percentage widths`, async () => {
      const [stylesheet, feed, item] = await Promise.all([
        readFile(path.join(root, theme.stylesheet), "utf8"),
        template(theme.directory, "web-feed.mustache"),
        template(theme.directory, "web-item.mustache"),
      ]);
      for (const rule of theme.reservedSpace) {
        expect(stylesheet).toMatch(rule);
      }
      // The templates themselves must never size media as a percentage.
      expect(feed).not.toMatch(/\bwidth="\d+%"/u);
      expect(item).not.toMatch(/\bwidth="\d+%"/u);
    });

    it(`omits a poster when an item has no cover image on ${theme.key}`, async () => {
      const context = {
        ...feedContext(),
        items: [{
          _microfeed: {
            date_published_short: "Aug 1, 2026",
            is_first_image: true,
            is_video: true,
            web_url: "https://example.test/i/film/",
          },
          attachments: [{mime_type: "video/mp4", url: videoUrl}],
          content_text: "A film without cover art.",
          id: "film",
          title: "Film",
        }],
      };
      const rendered = Mustache.render(
        await template(theme.directory, "web-feed.mustache"),
        context,
      );
      expect(rendered).not.toContain('poster=""');
    });

    it(`does not leave an image without a loading strategy on ${theme.key}`, async () => {
      const html = Mustache.render(
        await template(theme.directory, "web-feed.mustache"),
        feedContext(),
      );
      for (const tag of images(html)) {
        expect(tag).toMatch(/\bloading="(?:eager|lazy)"/u);
      }
    });
  }
});

describe("default theme platform lazy loading", () => {
  it("no longer replaces images with a scripted loader", async () => {
    const [script, source, styles] = await Promise.all([
      readFile(path.join(root, "themes/default/web-body-end.mustache"), "utf8"),
      readFile(path.join(root, "themes/default/src/main.ts"), "utf8"),
      readFile(path.join(root, "themes/default/src/theme.css"), "utf8"),
    ]);
    for (const code of [script, source]) {
      expect(code).not.toContain("IntersectionObserver");
      expect(code).not.toContain("enableLazyImages");
      expect(code).not.toContain("data-src");
    }
    expect(styles).not.toContain(".loader");
  });
});

describe("theme-kit starter image contract", () => {
  const directory = "packages/theme-kit/assets/starter";

  it("prioritises the first feed image and keeps the rest lazy", async () => {
    const html = Mustache.render(
      await template(directory, "web-feed.mustache"),
      feedContext(),
    );
    expectPrioritised(imageFor(html, coverUrl));
    expectDeferred(imageFor(html, "https://example.test/second.jpg"));
  });

  it("describes and prioritises the item cover", async () => {
    const html = Mustache.render(
      await template(directory, "web-item.mustache"),
      itemContext({}, {mime_type: "image/jpeg", url: attachmentUrl}),
    );
    const cover = imageFor(html, coverUrl);
    expectPrioritised(cover);
    expect(cover).toContain('alt="Item title"');
  });

  it("reserves space for both starter images", async () => {
    const header = await template(directory, "web-header.mustache");
    expect(header).toMatch(/\.mf-thumb\s*\{[^}]*aspect-ratio/u);
    expect(header).toMatch(/\.mf-cover\s*\{[^}]*aspect-ratio/u);
  });
});
