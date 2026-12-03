import {describe, expect, it} from "vitest";

import {
  PROOFREADING_CATEGORIES,
  applicableProposalFingerprints,
  applyProofreadingProposal,
  editDistance,
  extractProofreadingText,
  occurrenceOffsets,
  proofreadingProposalStatuses,
  proposalFingerprint,
  validateProofreadingProposals,
  type ProofreadingProposal,
  type ProofreadingSource,
} from "@/shared/Proofreading";

function proposal(
  overrides: Partial<ProofreadingProposal> = {},
): ProofreadingProposal {
  return {
    category: PROOFREADING_CATEGORIES.GRAMMAR,
    original: "alot",
    reason: "“A lot” is two words.",
    replacement: "a lot",
    ...overrides,
  };
}

function source(text: string): ProofreadingSource {
  return {excluded: [], text};
}

describe("proofreading source extraction", () => {
  it("excludes code, links, quotations, URLs, and email addresses", () => {
    const extracted = extractProofreadingText([
      "<p>Read <a href=\"https://example.com\">the guide</a> now.</p>",
      "<pre><code>const value = 1;</code></pre>",
      "<blockquote>Quoted words here.</blockquote>",
      "<p>She wrote “a private note” and visited https://example.com/page.</p>",
      "<p>He called it 'a private note' in passing.</p>",
      "<p>Write to editor@example.com for help.</p>",
      "<p>See example.com/teh for details.</p>",
      "<p>“Line one<br>teh line two”</p>",
      "<p>“outer “inner” tail”</p>",
      "<p>‘It’s a teh note’</p>",
      "<p>‘outer ‘inner’ tail’</p>",
      "<div class=\"ql-code-block-container\"><div class=\"ql-code-block\">const teh = 1;</div></div>",
    ].join(""));
    for (const value of [
      "the guide",
      "const value",
      "Quoted words",
      "a private note",
      "'a private note'",
      "https://example.com/page",
      "editor@example.com",
      "example.com/teh",
      "teh line two",
      "a teh note",
      "inner",
      "const teh",
    ]) {
      const offsets = occurrenceOffsets(extracted.text, value);
      expect(offsets).toHaveLength(0);
    }
    expect(extracted.text).toContain("Read");
    expect(extracted.text).toContain("now.");
  });

  it("keeps ordinary prose available for a proposal", () => {
    const extracted = extractProofreadingText("<p>It is alot of work.</p>");
    expect(extracted.text).toContain("alot");
    expect(extracted.excluded).toEqual([]);
  });

  it("does not mistake dotted product names for URLs", () => {
    const extracted = extractProofreadingText(
      "<p>Node.js and Kiran.Brahma are names, not addresses.</p>",
    );
    expect(extracted.text).toContain("Node.js");
    expect(extracted.text).toContain("Kiran.Brahma");
  });
});

describe("proposal validation", () => {
  it("accepts a proposal whose original appears exactly once", () => {
    const result = validateProofreadingProposals(
      {proposals: [proposal()]},
      source("It is alot of work."),
    );
    expect(result.proposals).toHaveLength(1);
    expect(result.discarded).toBe(0);
  });

  it("discards an absent original and a duplicated original", () => {
    const absent = validateProofreadingProposals(
      {proposals: [proposal({original: "missing phrase"})]},
      source("It is alot of work."),
    );
    expect(absent.proposals).toEqual([]);
    expect(absent.discarded).toBe(1);

    const duplicated = validateProofreadingProposals(
      {proposals: [proposal({original: "alot"})]},
      source("alot and alot again."),
    );
    expect(duplicated.proposals).toEqual([]);
    expect(duplicated.discarded).toBe(1);
  });

  it("rejects a typo or spelling replacement beyond the edit-distance threshold", () => {
    const rewrite = validateProofreadingProposals({
      proposals: [proposal({
        category: PROOFREADING_CATEGORIES.TYPO,
        original: "alot",
        replacement: "a great deal of",
      })],
    }, source("It is alot of work."));
    expect(rewrite.proposals).toEqual([]);
    expect(rewrite.discarded).toBe(1);

    const typo = validateProofreadingProposals({
      proposals: [proposal({
        category: PROOFREADING_CATEGORIES.TYPO,
        original: "teh",
        replacement: "the",
      })],
    }, source("This is teh draft."));
    expect(typo.proposals).toHaveLength(1);
  });

  it("discards a proposal that lands inside an excluded range", () => {
    const extracted = extractProofreadingText(
      "<p>She wrote “alot” in the margin.</p>",
    );
    const result = validateProofreadingProposals(
      {proposals: [proposal()]},
      extracted,
    );
    expect(result.proposals).toEqual([]);
    expect(result.discarded).toBe(1);
  });

  it("honours allowed categories and the author's rejections", () => {
    const grammarOnly = validateProofreadingProposals({
      proposals: [proposal({category: PROOFREADING_CATEGORIES.USAGE})],
    }, source("It is alot of work."), {
      allowedCategories: new Set([PROOFREADING_CATEGORIES.GRAMMAR]),
    });
    expect(grammarOnly.proposals).toEqual([]);

    const rejected = validateProofreadingProposals(
      {proposals: [proposal()]},
      source("It is alot of work."),
      {rejected: new Set([proposalFingerprint(proposal())])},
    );
    expect(rejected.proposals).toEqual([]);
    expect(rejected.discarded).toBe(1);
  });

  it("ignores malformed candidates instead of repairing them", () => {
    const result = validateProofreadingProposals({
      proposals: [
        null,
        {original: "alot", replacement: "a lot", reason: "", category: "grammar"},
        {original: "alot", replacement: "a lot", reason: "ok", category: "style"},
        "not an object",
      ],
    }, source("It is alot of work."));
    expect(result.proposals).toEqual([]);
    expect(result.discarded).toBe(4);
  });
});

describe("applying a proposal", () => {
  it("reports which proposals can be applied before the author clicks", () => {
    const plain = applicableProposalFingerprints(
      "<p>It is alot of work.</p>",
      [proposal()],
    );
    expect(plain).toEqual(new Set([proposalFingerprint(proposal())]));

    const formatted = applicableProposalFingerprints(
      "<p>It is al<strong>o</strong>t of work.</p>",
      [proposal()],
    );
    expect(formatted).toEqual(new Set());
  });

  it("never applies a proposal through an attribute", () => {
    const result = applyProofreadingProposal(
      '<p>te&#104;</p><img alt="teh">',
      {original: "teh", replacement: "the"},
    );
    expect(result).toEqual({applied: false, reason: "ambiguous"});
  });

  it("never applies a proposal through an HTML entity", () => {
    const result = applyProofreadingProposal(
      "<p>Tom &amp; Jerry</p>",
      {original: "&", replacement: "and"},
    );
    expect(result).toEqual({applied: false, reason: "ambiguous"});
  });

  it("escapes markup in a replacement instead of injecting it", () => {
    const result = applyProofreadingProposal("<p>alot</p>", {
      original: "alot",
      replacement: "<img src=x onerror=alert(1)>",
    });
    expect(result).toEqual({
      applied: true,
      html: "<p>&lt;img src=x onerror=alert(1)&gt;</p>",
    });
  });

  it("reports stale proposals as missing and formatting spans as ambiguous", () => {
    const statuses = proofreadingProposalStatuses(
      "<p>It is al<strong>o</strong>t of work.</p>",
      [proposal()],
    );
    expect(statuses.get(proposalFingerprint(proposal()))).toBe("ambiguous");

    const missing = proofreadingProposalStatuses(
      "<p>Clean text.</p>",
      [proposal()],
    );
    expect(missing.get(proposalFingerprint(proposal()))).toBe("missing");
  });

  it("does not interpret replacement patterns in the replacement text", () => {
    const result = applyProofreadingProposal("<p>Cost: 10.</p>", {
      original: "10",
      replacement: "$& dollars",
    });
    expect(result).toEqual({
      applied: true,
      html: "<p>Cost: $&amp; dollars.</p>",
    });
  });

  it("changes only the matched span", () => {
    const result = applyProofreadingProposal(
      "<p>It is alot of work, but alot is fixable.</p>",
      {original: "alot", replacement: "a lot"},
    );
    expect(result.applied).toBe(false);

    const single = applyProofreadingProposal(
      "<p>It is alot of work.</p>",
      {original: "alot", replacement: "a lot"},
    );
    expect(single).toEqual({
      applied: true,
      html: "<p>It is a lot of work.</p>",
    });
  });

  it("refuses a proposal that spans inline formatting", () => {
    const result = applyProofreadingProposal(
      "<p>It is al<strong>o</strong>t of work.</p>",
      {original: "alot", replacement: "a lot"},
    );
    expect(result).toEqual({applied: false, reason: "ambiguous"});
  });

  it("reports a missing original instead of guessing", () => {
    expect(applyProofreadingProposal("<p>Clean text.</p>", {
      original: "alot",
      replacement: "a lot",
    })).toEqual({applied: false, reason: "missing"});
  });
});

describe("edit distance", () => {
  it("counts adjacent transposition as two edits and bounds the result", () => {
    expect(editDistance("teh", "the")).toBe(2);
    expect(editDistance("teh", "the", 1)).toBe(2);
    expect(editDistance("kitten", "sitting")).toBe(3);
  });
});
