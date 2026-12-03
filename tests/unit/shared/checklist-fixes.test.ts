import {describe, expect, it} from "vitest";

import type {ChecklistFinding} from "@/shared/ChecklistFindings";
import {
  applyChecklistFixes,
  applyChecklistFindingFixes,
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

describe("occurrence-specific fixes", () => {
  it("applies a fix only at the occurrence its ordinal names", () => {
    const text = "It's here. Later, It's there.";
    const result = applyChecklistFixes(`<p>${text}</p>`, [{
      ordinal: 1,
      original: "It's",
      replacement: "It’s",
    }]);
    expect(result.html).toBe("<p>It's here. Later, It’s there.</p>");
  });

  it("reports a fix whose ordinal is past the occurrences as not applied", () => {
    const text = "It's here.";
    const result = applyChecklistFixes(`<p>${text}</p>`, [{
      ordinal: 5,
      original: "It's",
      replacement: "It’s",
    }]);
    expect(result).toEqual({applied: false, html: `<p>${text}</p>`, replaced: 0});
  });

  it("applies fixes whose occurrences sit beside inline formatting", () => {
    const html = '<p>It\'s <em>fine</em> and "quoted" text.</p>';
    const result = applyChecklistFixes(html, [
      {ordinal: 0, original: "It's", replacement: "It’s"},
      {ordinal: 0, original: '"quoted"', replacement: "“quoted”"},
    ]);
    expect(result.html).toBe(
      '<p>It’s <em>fine</em> and “quoted” text.</p>',
    );
    expect(result.replaced).toBe(2);
  });
});

describe("applying a convention's findings", () => {
  it("applies body and title fixes and returns only the changed fields", () => {
    const findings: ChecklistFinding[] = [
      {
        field: "description",
        fix: {original: '"a"', replacement: "“a”"},
        message: "Use curly quotes.",
        rule: "quote-style",
        severity: "warn",
      },
      {
        field: "title",
        fix: {original: '"b"', replacement: "“b”"},
        message: "Use curly quotes.",
        rule: "quote-style",
        severity: "warn",
      },
    ];
    expect(applyChecklistFindingFixes(
      {body: '<p>"a"</p>', title: '"b"'},
      findings,
    )).toEqual({
      body: "<p>“a”</p>",
      replaced: 2,
      title: "“b”",
    });
  });

  it("does not return a field whose finding could not be applied", () => {
    const findings: ChecklistFinding[] = [{
      field: "description",
      fix: {original: '"missing"', replacement: "“missing”"},
      message: "Use curly quotes.",
      rule: "quote-style",
      severity: "warn",
    }];
    expect(applyChecklistFindingFixes(
      {body: "<p>No quotes here.</p>", title: "A title"},
      findings,
    )).toEqual({replaced: 0});
  });
});
