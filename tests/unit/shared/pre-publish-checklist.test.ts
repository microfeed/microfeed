import {describe, expect, it} from "vitest";

import {applyChecklistFixes} from "@/shared/ChecklistFixes";
import {HOUSE_STYLE_DEFAULTS} from "@/shared/HouseStyle";
import {
  blockingFindings,
  checkItemForPublication,
  type ChecklistFinding,
  type ChecklistItem,
} from "@/shared/PrePublishChecklist";

const NOW = Date.parse("2026-12-03T00:00:00.000Z");

function item(overrides: Partial<ChecklistItem> = {}): ChecklistItem {
  return {
    categories: ["category-1"],
    content_html:
      "<h2>Start</h2>" +
      "<p>This is a clean post with no problems.</p>" +
      '<p><a href="/i/other-post/">Read the other post</a></p>' +
      '<p><img src="/media/photo.png" alt="A photo"></p>',
    pub_date_ms: NOW - 86_400_000,
    seo_description: "A short, explicit SEO description.",
    title: "A clean post",
    ...overrides,
  };
}

function context(overrides: Record<string, unknown> = {}) {
  return {
    knownItemSlugs: ["other-post"],
    knownPaths: ["/i/other-post/"],
    now: NOW,
    ...overrides,
  };
}

function only(findings: ChecklistFinding[], rule: string): ChecklistFinding {
  expect(findings).toHaveLength(1);
  expect(findings[0]?.rule).toBe(rule);
  return findings[0]!;
}

describe("pre-publish checklist", () => {
  it("produces no findings for a clean item", () => {
    expect(checkItemForPublication(item(), context())).toEqual([]);
  });

  it("flags a missing or empty title as blocking", () => {
    for (const title of ["", "   "]) {
      const finding = only(
        checkItemForPublication(item({title}), context()),
        "missing-title",
      );
      expect(finding).toEqual({
        field: "title",
        message: "A title is required.",
        rule: "missing-title",
        severity: "block",
      });
    }
  });

  it("flags a missing SEO description only when the body fallback truncates", () => {
    const longBody = `<p>${Array.from(
      {length: 30},
      (_, index) => `word${index}`,
    ).join(" ")}</p>`;
    const finding = only(
      checkItemForPublication(
        item({content_html: longBody, seo_description: undefined}),
        context(),
      ),
      "missing-description",
    );
    expect(finding).toEqual({
      field: "seo.description",
      message:
        "Add an SEO description; the body fallback will be cut short in search results.",
      rule: "missing-description",
      severity: "block",
    });

    expect(checkItemForPublication(
      item({
        content_html: longBody,
        seo_description: "Explicit description.",
      }),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({content_html: "<p>Short body.</p>", seo_description: undefined}),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({
        content_html: "<p>One paragraph.</p><p>Two paragraph.</p>",
        seo_description: undefined,
      }),
      context(),
    )).toEqual([]);
  });

  it("flags an item with no category as blocking", () => {
    const finding = only(
      checkItemForPublication(item({categories: []}), context()),
      "missing-category",
    );
    expect(finding).toEqual({
      field: "categories",
      message: "Choose at least one category.",
      rule: "missing-category",
      severity: "block",
    });

  });

  it("flags a series item without a series number as blocking", () => {
    for (const seriesNumber of [undefined, null, 0]) {
      const finding = only(
        checkItemForPublication(
          item({series_id: "series-1", series_number: seriesNumber}),
          context(),
        ),
        "missing-series-number",
      );
      expect(finding).toEqual({
        field: "series.series_number",
        message: "A series item needs a series number.",
        rule: "missing-series-number",
        severity: "block",
      });
    }

    expect(checkItemForPublication(
      item({series_id: "series-1", series_number: 2}),
      context(),
    )).toEqual([]);
  });

  it("flags a heading level that skips a step as advisory", () => {
    const finding = only(
      checkItemForPublication(
        item({
          content_html:
            "<h2>One</h2><p>Text.</p><h4>Deep</h4><p>More text.</p>",
        }),
        context(),
      ),
      "heading-skip",
    );
    expect(finding).toEqual({
      field: "description",
      message: "Heading level jumps from h2 to h4.",
      rule: "heading-skip",
      severity: "warn",
    });

    expect(checkItemForPublication(
      item({content_html: "<h2>One</h2><h3>Two</h3><h4>Three</h4>"}),
      context(),
    )).toEqual([]);

    const firstHeading = only(
      checkItemForPublication(
        item({content_html: "<h3>Starts too deep</h3><p>Text.</p>"}),
        context(),
      ),
      "heading-skip",
    );
    expect(firstHeading.message).toBe("Heading level jumps from h2 to h3.");
  });

  it("flags an explicit slug that collides with another item as blocking", () => {
    const finding = only(
      checkItemForPublication(
        item({slug: "other-post"}),
        context(),
      ),
      "slug-collision",
    );
    expect(finding).toEqual({
      field: "seo.slug",
      message: "The URL slug “other-post” is already used by another item.",
      rule: "slug-collision",
      severity: "block",
    });

    expect(checkItemForPublication(
      item({slug: "brand-new-post"}),
      context(),
    )).toEqual([]);
  });

  it("flags an internal link that does not resolve as blocking", () => {
    const finding = only(
      checkItemForPublication(
        item({
          content_html:
            '<p><a href="/i/missing-post/">Missing</a></p>',
        }),
        context(),
      ),
      "broken-internal-link",
    );
    expect(finding).toEqual({
      field: "description",
      message: "The internal link “/i/missing-post/” does not resolve.",
      rule: "broken-internal-link",
      severity: "block",
    });

    expect(checkItemForPublication(
      item({content_html: '<p><a href="https://example.com/missing/">Outside</a></p>'}),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({content_html: '<p><a href="/i/missing-post/">Missing</a></p>'}),
      {now: NOW},
    )).toEqual([]);
  });

  it("flags an image without alternative text as blocking", () => {
    const finding = only(
      checkItemForPublication(
        item({content_html: '<p><img src="/media/photo.png"></p>'}),
        context(),
      ),
      "missing-image-alt",
    );
    expect(finding).toEqual({
      field: "description",
      message: "An image is missing alternative text.",
      rule: "missing-image-alt",
      severity: "block",
    });

    expect(checkItemForPublication(
      item({content_html: '<p><img src="/media/photo.png" alt=""></p>'}),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({content_html: '<p><img src="/media/photo.png" alt="   "></p>'}),
      context(),
    )).toEqual([
      expect.objectContaining({rule: "missing-image-alt", severity: "block"}),
    ]);
  });

  it("flags placeholder text left in the body as blocking", () => {
    expect(checkItemForPublication(
      item({content_html: "<p>Todo el día en la playa.</p>"}),
      context(),
    )).toEqual([]);

    for (const [body, phrase] of [
      ["<p>TODO: finish this section.</p>", "TODO"],
      ["<p>Lorem ipsum dolor sit amet.</p>", "Lorem ipsum"],
      ["<p>[insert opening line]</p>", "[insert opening line]"],
    ] as const) {
      const finding = only(
        checkItemForPublication(item({content_html: body}), context()),
        "placeholder-text",
      );
      expect(finding).toEqual({
        field: "description",
        message: `Placeholder text “${phrase}” is still in the body.`,
        rule: "placeholder-text",
        severity: "block",
      });
    }
  });

  it("flags a future publish date as advisory", () => {
    const finding = only(
      checkItemForPublication(
        item({pub_date_ms: NOW + 60_000}),
        context(),
      ),
      "future-publish-date",
    );
    expect(finding).toEqual({
      field: "date_published",
      message:
        "The publish date is in the future, so the item will not appear yet.",
      rule: "future-publish-date",
      severity: "warn",
    });

    expect(checkItemForPublication(
      item({pub_date_ms: NOW}),
      context(),
    )).toEqual([]);
  });

  it("flags repeated words as advisory", () => {
    const finding = only(
      checkItemForPublication(
        item({content_html: "<p>This is is a test.</p>"}),
        context(),
      ),
      "repeated-words",
    );
    expect(finding).toEqual({
      field: "description",
      message: "Repeated word “is”.",
      rule: "repeated-words",
      severity: "warn",
    });

    expect(checkItemForPublication(
      item({content_html: "<p>She had had enough.</p>"}),
      context(),
    )).toEqual([]);
  });

  it("flags stray double or trailing whitespace as advisory", () => {
    for (const body of [
      "<p>Hello  world</p>",
      "<p>Hello world </p>",
      "<p>Hello world  \n</p>",
    ]) {
      const finding = only(
        checkItemForPublication(item({content_html: body}), context()),
        "stray-whitespace",
      );
      expect(finding).toEqual({
        field: "description",
        message: "Remove the extra or trailing whitespace.",
        rule: "stray-whitespace",
        severity: "warn",
      });
    }

    expect(checkItemForPublication(
      item({content_html: "<p>Hello world</p>"}),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({content_html: "<p>Use the <code>foo</code> command.</p>"}),
      context(),
    )).toEqual([]);
    expect(checkItemForPublication(
      item({
        content_html:
          '<p>Hello <img src="/media/photo.png" alt="Photo"> world</p>',
      }),
      context(),
    )).toEqual([]);
  });

  it("reports each straight quote as an advisory style finding naming the convention", () => {
    const findings = checkItemForPublication(
      item({content_html: `<p>It's a "quote".</p>`}),
      context(),
    );
    expect(findings.map(({rule}) => rule))
      .toEqual(["quote-style", "quote-style"]);
    for (const finding of findings) {
      expect(finding).toMatchObject({
        convention: "quoteStyle",
        field: "description",
        severity: "warn",
      });
      expect(finding.fix).toBeDefined();
      expect(finding.exceptionKey?.context).toEqual(expect.any(String));
    }

    expect(checkItemForPublication(
      item({content_html: "<p>It’s a “quote”.</p>"}),
      context(),
    )).toEqual([]);

    const titleFindings = checkItemForPublication(
      item({content_html: "<p>Body.</p>", title: 'A "quoted" title'}),
      context(),
    );
    expect(titleFindings).toHaveLength(1);
    expect(titleFindings[0]?.field).toBe("title");
    expect(checkItemForPublication(
      item({content_html: "<p><code>const value = 'straight';</code></p>"}),
      context(),
    )).toEqual([]);
  });

  it("runs no new convention until the author configures it", () => {
    const plain = item({content_html: "<p>I have 3 cats and a colourful hat.</p>"});
    expect(checkItemForPublication(plain, context())).toEqual([]);

    const findings = checkItemForPublication(plain, {
      ...context(),
      style: {...HOUSE_STYLE_DEFAULTS, numberStyle: "words"},
    });
    expect(findings).toContainEqual(expect.objectContaining({
      convention: "numberStyle",
      rule: "number-style",
    }));

    const numberFinding = findings.find(({rule}) => rule === "number-style")!;
    expect(checkItemForPublication(plain, {
      ...context(),
      style: {...HOUSE_STYLE_DEFAULTS, numberStyle: "words"},
      styleExceptions: [{
        context: numberFinding.exceptionKey!.context,
        field: "description",
        original: numberFinding.exceptionKey!.original,
        rule: "number-style",
      }],
    })).toEqual([]);
  });

  it("re-evaluates an item when a convention changes", () => {
    const body = "<p>Published 3 December 2026.</p>";
    expect(checkItemForPublication(item({content_html: body}), {
      ...context(),
      style: {...HOUSE_STYLE_DEFAULTS, dateFormat: "uk"},
    })).toEqual([]);
    expect(checkItemForPublication(item({content_html: body}), {
      ...context(),
      style: {...HOUSE_STYLE_DEFAULTS, dateFormat: "us"},
    })).toContainEqual(expect.objectContaining({
      convention: "dateFormat",
      rule: "date-format",
      fix: expect.objectContaining({
        original: "3 December 2026",
        replacement: "December 3, 2026",
      }),
    }));
  });

  it("classifies blocking and advisory findings separately", () => {
    const findings = checkItemForPublication(
      item({
        categories: [],
        content_html: "<p>This is is a test. </p>",
        title: "",
      }),
      context(),
    );
    expect(findings.map(({rule}) => rule)).toEqual([
      "missing-title",
      "missing-category",
      "repeated-words",
      "stray-whitespace",
    ]);
    expect(blockingFindings(findings).map(({rule}) => rule)).toEqual([
      "missing-title",
      "missing-category",
    ]);
    expect(findings.every(({severity}) =>
      severity === "block" || severity === "warn")).toBe(true);
  });


});

  it("reports an over-long quote for manual correction without an unbounded fix", () => {
    const longQuote = `"${"word ".repeat(140).trim()}"`;
    const findings = checkItemForPublication(
      item({content_html: `<p>${longQuote}</p>`}),
      context(),
    ).filter(({convention}) => convention === "quoteStyle");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.convention).toBe("quoteStyle");
    expect(findings[0]?.fix).toBeUndefined();
    expect(findings[0]?.exceptionKey?.original.length).toBeLessThanOrEqual(200);
  });

describe("style fixes stay at the reported occurrence", () => {
  it("does not rewrite a digit a date rule deliberately skipped", () => {
    const body = "<p>I have 3 cats on December 3, 2026.</p>";
    const findings = checkItemForPublication(
      item({content_html: body}),
      {...context(), style: {...HOUSE_STYLE_DEFAULTS, numberStyle: "words"}},
    ).filter(({convention}) => convention === "numberStyle");
    expect(findings).toHaveLength(1);
    const result = applyChecklistFixes(body, findings.map(({fix}) => fix!));
    expect(result.html).toBe(
      "<p>I have three cats on December 3, 2026.</p>",
    );
  });

  it("does not rewrite an occurrence the author allowed", () => {
    const body = '<p>He said "hi". She said "hi".</p>';
    const all = checkItemForPublication(item({content_html: body}), context());
    expect(all).toHaveLength(2);
    const first = all[0]!;
    const remaining = checkItemForPublication(
      item({content_html: body}),
      {
        ...context(),
        styleExceptions: [{
          context: first.exceptionKey!.context,
          field: "description",
          original: first.exceptionKey!.original,
          rule: "quote-style",
        }],
      },
    );
    expect(remaining).toHaveLength(1);
    const result = applyChecklistFixes(
      body,
      remaining.map(({fix}) => fix!),
    );
    expect(result.html).toBe('<p>He said "hi". She said “hi”.</p>');
  });

  it("does not rewrite a spelling variant inside quoted material", () => {
    const body =
      '<p>He wrote, “the color is fine”, but the color here is mine.</p>';
    const findings = checkItemForPublication(
      item({content_html: body}),
      {...context(), style: {...HOUSE_STYLE_DEFAULTS, spellingVariant: "uk"}},
    ).filter(({convention}) => convention === "spellingVariant");
    expect(findings).toHaveLength(1);
    const result = applyChecklistFixes(body, findings.map(({fix}) => fix!));
    expect(result.html).toContain("“the color is fine”");
    expect(result.html).toContain("the colour here is mine");
  });
});

describe("style occurrence identity", () => {
  it("distinguishes two identical occurrences when one is excepted", () => {
    const body = '<p>He said "hi".</p><p>He said "hi".</p>';
    const all = checkItemForPublication(item({content_html: body}), context());
    expect(all).toHaveLength(2);
    const first = all[0]!;
    const remaining = checkItemForPublication(
      item({content_html: body}),
      {
        ...context(),
        styleExceptions: [{
          context: first.exceptionKey!.context,
          field: "description",
          original: first.exceptionKey!.original,
          rule: "quote-style",
        }],
      },
    );
    expect(remaining).toHaveLength(1);
    const result = applyChecklistFixes(
      body,
      remaining.map(({fix}) => fix!),
    );
    expect(result.html).toBe(
      '<p>He said "hi".</p><p>He said “hi”.</p>',
    );
  });

  it("applies every reported quote fix across inline formatting", () => {
    const body = '<p>It\'s <em>fine</em> and "quoted" text.</p>';
    const findings = checkItemForPublication(
      item({content_html: body}),
      context(),
    );
    expect(findings).toHaveLength(2);
    const result = applyChecklistFixes(body, findings.map(({fix}) => fix!));
    expect(result.html).toBe(
      '<p>It’s <em>fine</em> and “quoted” text.</p>',
    );
  });
});
