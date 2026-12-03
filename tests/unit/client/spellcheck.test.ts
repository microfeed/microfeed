import {beforeAll, describe, expect, it} from "vitest";

import {
  checkSpelling,
  spellingWordsForHighlight,
  unresolvedSpellingWords,
  type SpellDictionary,
} from "@/client/spellcheck/Spellchecker";
import {loadDictionary} from "@/client/spellcheck/dictionaries";
import {
  extractProofreadingText,
  proposalFingerprint,
  type ProofreadingSource,
} from "@/shared/Proofreading";

let us: SpellDictionary;
let uk: SpellDictionary;

beforeAll(async () => {
  [us, uk] = await Promise.all([loadDictionary("us"), loadDictionary("uk")]);
}, 30_000);

function source(html: string): ProofreadingSource {
  return extractProofreadingText(html);
}

describe("local spelling", () => {
  it("respects the configured US or UK dictionary", () => {
    const american = checkSpelling(source("<p>The colour of the sky.</p>"), {
      dictionary: us,
    });
    expect(american.proposals.map((proposal) => proposal.replacement))
      .toContain("color");
    expect(american.misspelledWords).toContain("colour");

    const british = checkSpelling(source("<p>The colour of the sky.</p>"), {
      dictionary: uk,
    });
    expect(british.proposals).toEqual([]);
    expect(british.misspelledWords).toEqual([]);
  });

  it("stops flagging a word the author added to the personal dictionary", () => {
    const html = "<p>Microfeed is my publishing tool.</p>";
    const flagged = checkSpelling(source(html), {dictionary: us});
    expect(flagged.misspelledWords).toContain("Microfeed");

    const accepted = checkSpelling(source(html), {
      dictionary: us,
      personalWords: ["microfeed"],
    });
    expect(accepted.misspelledWords).not.toContain("Microfeed");
    expect(accepted.proposals).toEqual([]);
  });

  it("stops flagging a personal word even when it is possessive", () => {
    const result = checkSpelling(
      source("<p>Microfeed’s editor and Kiran’s notes.</p>"),
      {dictionary: us, personalWords: ["microfeed", "Kiran"]},
    );
    expect(result.misspelledWords).toEqual([]);
    expect(result.proposals).toEqual([]);
  });

  it("accepts hyphenated and dotted personal entries", () => {
    const result = checkSpelling(
      source("<p>I use Kiran-Brahma and Node.js daily.</p>"),
      {dictionary: us, personalWords: ["Kiran-Brahma", "Node.js"]},
    );
    expect(result.misspelledWords).toEqual([]);
    expect(result.proposals).toEqual([]);
  });

  it("accepts a personal abbreviation with trailing punctuation", () => {
    const result = checkSpelling(
      source("<p>Kiran.Brahma. writes here.</p>"),
      {dictionary: us, personalWords: ["Kiran.Brahma."]},
    );
    expect(result.misspelledWords).not.toContain("Kiran.Brahma");
  });

  it("separates unresolved words from rejected suggestions", () => {
    const fingerprint = proposalFingerprint({
      category: "typo" as const,
      original: "teh",
      replacement: "the",
    });
    const result = {
      dictionaryWords: {[fingerprint]: "teh"},
      misspelledWords: ["teh"],
    };
    expect(unresolvedSpellingWords(result)).toEqual([]);
    expect(spellingWordsForHighlight(result, new Set())).toEqual(["teh"]);
    expect(spellingWordsForHighlight(result, new Set([fingerprint])))
      .toEqual([]);
  });

  it("proposes a typo but never a distant rewrite", () => {
    const result = checkSpelling(source("<p>This is teh draft.</p>"), {
      dictionary: us,
    });
    const typo = result.proposals.find((proposal) => proposal.original === "teh");
    expect(typo).toMatchObject({category: "typo", replacement: "the"});
    for (const proposal of result.proposals) {
      expect(proposal.original.length).toBeLessThan(20);
    }
  });

  it("leaves code, links, URLs, and quotations out of the proposals", () => {
    const result = checkSpelling(source([
      "<p>Visit <a href=\"https://exmaple.com\">https://exmaple.com</a> now.</p>",
      "<pre><code>const exmaple = 1;</code></pre>",
      "<p>She wrote “exmaple” in the margin.</p>",
    ].join("")), {dictionary: us});
    expect(result.misspelledWords).not.toContain("exmaple");
    expect(result.proposals.map((proposal) => proposal.original))
      .not.toContain("exmaple");
  });

  it("makes a repeated misspelling applicable without changing its neighbours", () => {
    const text = "<p>teh cat and teh dog.</p>";
    const result = checkSpelling(source(text), {dictionary: us});
    const proposals = result.proposals.filter((proposal) =>
      proposal.original.includes("teh"));
    expect(proposals).toHaveLength(2);
    for (const proposal of proposals) {
      expect(proposal.original.split("teh")).toHaveLength(2);
    }
    expect(new Set(proposals.map((proposal) => proposal.original)).size)
      .toBe(2);
  });
});
