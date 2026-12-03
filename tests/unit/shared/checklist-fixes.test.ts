import {describe, expect, it} from "vitest";

import {
  applyChecklistFixes,
  applyChecklistTextFixes,
} from "@/shared/ChecklistFixes";

describe("checklist fix application", () => {
  it("applies every occurrence of a verbatim substitution to text content", () => {
    const result = applyChecklistFixes(
      '<p>It\'s a "quote". It\'s fine.</p>',
      [
        {original: "It's", replacement: "It’s"},
        {original: '"quote"', replacement: "“quote”"},
      ],
    );
    expect(result.applied).toBe(true);
    expect(result.replaced).toBe(3);
    expect(result.html).toBe('<p>It’s a “quote”. It’s fine.</p>');
  });

  it("does not touch an attribute or a code block", () => {
    const result = applyChecklistFixes(
      '<p title="It\'s an attribute"><code>It\'s code.</code> It\'s prose.</p>',
      [{original: "It's", replacement: "It’s"}],
    );
    expect(result.applied).toBe(true);
    expect(result.replaced).toBe(1);
    expect(result.html).toBe(
      '<p title="It\'s an attribute"><code>It\'s code.</code> It’s prose.</p>',
    );
  });

  it("reports a fix that cannot be applied instead of guessing", () => {
    const result = applyChecklistFixes('<p>&quot;quoted&quot;</p>', [{
      original: '"quoted"',
      replacement: "“quoted”",
    }]);
    expect(result).toEqual({applied: false, html: '<p>&quot;quoted&quot;</p>', replaced: 0});
  });

  it("prefers the longer substitution when two fixes overlap", () => {
    const result = applyChecklistFixes('<p>"a"</p>', [
      {original: '"a"', replacement: "“a”"},
      {original: "a", replacement: "b"},
    ]);
    expect(result.html).toBe("<p>“a”</p>");
  });
});

describe("checklist fix application to a plain-text field", () => {
  it("replaces every occurrence literally", () => {
    const result = applyChecklistTextFixes(
      'A "quoted" title and another "quoted" phrase',
      [{original: '"quoted"', replacement: "“quoted”"}],
    );
    expect(result.applied).toBe(true);
    expect(result.replaced).toBe(2);
    expect(result.html).toBe(
      "A “quoted” title and another “quoted” phrase",
    );
  });
});
