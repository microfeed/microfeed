import {describe, expect, it} from "vitest";

import {
  MEDIA_ALT_TEXT_MAX_LENGTH,
  feedWithImageAltText,
  fitMediaAltText,
  normalizeMediaAltText,
  resolveMediaAltText,
  validateMediaAltText,
} from "@/shared/MediaAltText";

describe("normalizeMediaAltText", () => {
  it("collapses whitespace and trims", () => {
    expect(normalizeMediaAltText("  A   red bicycle\n leaning on a wall  "))
      .toBe("A red bicycle leaning on a wall");
  });

  it("keeps an empty value empty", () => {
    expect(normalizeMediaAltText("   ")).toBe("");
  });
});

describe("validateMediaAltText", () => {
  it("accepts a description at the limit", () => {
    expect(validateMediaAltText("a".repeat(280))).toBeNull();
  });

  it("rejects a description beyond the limit", () => {
    expect(validateMediaAltText("a".repeat(281)))
      .toBe("Keep image descriptions to 280 characters or fewer.");
  });
});

describe("resolveMediaAltText", () => {
  it("reports an undescribed library asset as unknown, so the title fallback stays", () => {
    expect(resolveMediaAltText({
      asset: {altText: null, decorative: false},
    })).toEqual({known: false});
  });

  it("reports an image outside the library as unknown", () => {
    expect(resolveMediaAltText({})).toEqual({known: false});
  });

  it("uses the asset description", () => {
    expect(resolveMediaAltText({
      asset: {altText: "A red bicycle", decorative: false},
    })).toEqual({known: true, altText: "A red bicycle"});
  });

  it("suppresses alt text for a decorative asset", () => {
    expect(resolveMediaAltText({
      asset: {altText: "A red bicycle", decorative: true},
    })).toEqual({known: true, altText: ""});
  });

  it("prefers the item override over the asset description", () => {
    expect(resolveMediaAltText({
      asset: {altText: "A red bicycle", decorative: false},
      override: "My bicycle outside the cafe",
    })).toEqual({known: true, altText: "My bicycle outside the cafe"});
  });

  it("treats an empty override as absent", () => {
    expect(resolveMediaAltText({
      asset: {altText: "A red bicycle", decorative: false},
      override: "   ",
    })).toEqual({known: true, altText: "A red bicycle"});
  });

  it("lets an explicit item description describe a decorative asset for that item", () => {
    expect(resolveMediaAltText({
      asset: {altText: null, decorative: true},
      override: "A texture used as a divider",
    })).toEqual({known: true, altText: "A texture used as a divider"});
  });

  it("normalizes the value it resolves", () => {
    expect(resolveMediaAltText({override: "  two  spaces "})).toEqual({
      known: true,
      altText: "two spaces",
    });
  });
});

describe("fitMediaAltText", () => {
  it("leaves a short description alone", () => {
    expect(fitMediaAltText("A red bicycle")).toBe("A red bicycle");
  });

  it("clips a long description at a word boundary", () => {
    const fitted = fitMediaAltText("bicycle ".repeat(200));
    expect(fitted.length).toBeLessThanOrEqual(MEDIA_ALT_TEXT_MAX_LENGTH);
    expect(fitted.endsWith("bicycle")).toBe(true);
    expect(fitted).not.toMatch(/\s$/u);
  });

  it("strips trailing punctuation left by the clip", () => {
    const fitted = fitMediaAltText(`${"word ".repeat(60)}three, four`);
    expect(fitted.length).toBeLessThanOrEqual(MEDIA_ALT_TEXT_MAX_LENGTH);
    expect(fitted.endsWith(",")).toBe(false);
  });

  it("collapses whitespace before clipping", () => {
    expect(fitMediaAltText("  two   words  ")).toBe("two words");
  });
});

describe("feedWithImageAltText", () => {
  it("marks a decorative image as specified with no text", () => {
    const rendered = feedWithImageAltText(
      {items: [{id: "item0000001", image: "/media/production/a.avif"}]},
      new Map([["item0000001", {known: true as const, altText: ""}]]),
    );
    expect(rendered.items?.[0]).toMatchObject({
      image_alt: "",
      image_alt_specified: true,
    });
  });

  it("leaves an item without a resolution untouched", () => {
    const item = {id: "item0000001"};
    const feed = {items: [item]};
    expect(feedWithImageAltText(feed, new Map()).items?.[0]).toBe(item);
  });
});
