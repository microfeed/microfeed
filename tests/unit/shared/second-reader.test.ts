import {describe, expect, it} from "vitest";

import {
  SECOND_READER_MAX_QUESTIONS,
  applyQuestionDismissals,
  boundSecondReaderDraft,
  extractSecondReaderDraft,
  secondReaderQuestionFingerprint,
  validateSecondReaderQuestions,
} from "@/shared/SecondReader";

const draft = extractSecondReaderDraft([
  "<h2>Why notes</h2>",
  "<p>First paragraph.</p>",
  "<p>Second paragraph with <code>code()</code> and <em>emphasis</em>.</p>",
  "<ul><li>Item one.</li><li>Item two.</li></ul>",
  "<script>ignore()</script>",
].join(""));

describe("second reader draft", () => {
  it("numbers readable paragraphs and leaves code and scripts out", () => {
    expect(draft.paragraphs).toEqual([
      {index: 1, text: "Why notes"},
      {index: 2, text: "First paragraph."},
      {index: 3, text: "Second paragraph with code() and emphasis."},
      {index: 4, text: "Item one."},
      {index: 5, text: "Item two."},
    ]);
    expect(draft.text).toBe([
      "Why notes",
      "First paragraph.",
      "Second paragraph with code() and emphasis.",
      "Item one.",
      "Item two.",
    ].join("\n\n"));
  });

  it("keeps a draft with no prose empty", () => {
    expect(extractSecondReaderDraft("<p> </p><img src=\"x.png\">")).toEqual({
      paragraphs: [],
      text: "",
    });
  });

  it("bounds a long draft at a paragraph boundary and says so", () => {
    const long = extractSecondReaderDraft(
      Array.from({length: 50}, (_, index) => `<p>Paragraph ${index + 1}.</p>`)
        .join(""),
    );
    const bounded = boundSecondReaderDraft(long, 60);
    expect(bounded.truncated).toBe(true);
    expect(bounded.draft.text.length).toBeLessThanOrEqual(60);
    expect(bounded.draft.paragraphs.map((paragraph) => paragraph.index))
      .toEqual([1, 2, 3, 4]);
    expect(bounded.draft.text).toBe([
      "Paragraph 1.",
      "Paragraph 2.",
      "Paragraph 3.",
      "Paragraph 4.",
    ].join("\n\n"));
    expect(boundSecondReaderDraft(draft, 10_000)).toEqual({
      draft,
      truncated: false,
    });
  });

  it("clips a single paragraph longer than the whole budget", () => {
    const single = extractSecondReaderDraft(`<p>${"word ".repeat(4_000)}</p>`);
    const bounded = boundSecondReaderDraft(single, 100);
    expect(bounded.truncated).toBe(true);
    expect(bounded.draft.paragraphs).toHaveLength(1);
    expect(bounded.draft.text.length).toBeLessThanOrEqual(100);
  });
});

describe("second reader question validation", () => {
  // Written out rather than computed, so a fingerprint that forgot one of the
  // three fields cannot make this suite agree with itself.
  const DISMISSED_FINGERPRINT =
    "undefined-term\u00002\u0000What does “the system” mean here?";
  const undefinedTerm = {
    kind: "undefined-term" as const,
    paragraph: 2,
    question: "What does “the system” mean here?",
  };

  it("accepts a question anchored to a real paragraph", () => {
    const result = validateSecondReaderQuestions(
      {questions: [undefinedTerm]},
      draft,
    );
    expect(result).toEqual({
      discarded: 0,
      questions: [{...undefinedTerm, excerpt: "First paragraph."}],
    });
  });

  it("rejects any field that could carry replacement prose", () => {
    for (const candidate of [
      {...undefinedTerm, replacement: "A clearer sentence."},
      {...undefinedTerm, excerpt: "Text the model made up."},
      {...undefinedTerm, original: "First paragraph."},
    ]) {
      const result = validateSecondReaderQuestions({questions: [candidate]}, draft);
      expect(result.questions).toEqual([]);
      expect(result.discarded).toBe(1);
    }
  });

  it("discards a question that is not interrogative, anchored, or known", () => {
    const result = validateSecondReaderQuestions({questions: [
      undefinedTerm,
      {...undefinedTerm, question: "This is a statement."},
      {...undefinedTerm, question: "Is it? Is it really?"},
      {...undefinedTerm, paragraph: 0},
      {...undefinedTerm, paragraph: 99},
      {...undefinedTerm, paragraph: 1.5},
      {...undefinedTerm, kind: "style"},
    ]}, draft);
    expect(result.questions).toHaveLength(1);
    expect(result.discarded).toBe(6);
  });

  it("drops a repeated question and one dismissed for this draft", () => {
    const repeated = validateSecondReaderQuestions(
      {questions: [undefinedTerm, undefinedTerm]},
      draft,
    );
    expect(repeated.questions).toHaveLength(1);
    expect(repeated.discarded).toBe(1);

    const dismissed = validateSecondReaderQuestions(
      {questions: [undefinedTerm]},
      draft,
      {dismissed: new Set([DISMISSED_FINGERPRINT])},
    );
    expect(dismissed.questions).toEqual([]);
    expect(dismissed.discarded).toBe(1);
  });

  it("identifies a question by kind, paragraph, and text", () => {
    const base = {...undefinedTerm, excerpt: "First paragraph."};
    const fingerprint = secondReaderQuestionFingerprint(base);
    expect(fingerprint).not.toBe(
      secondReaderQuestionFingerprint({...base, kind: "repetition"}),
    );
    expect(fingerprint).not.toBe(
      secondReaderQuestionFingerprint({...base, paragraph: 1}),
    );
    expect(fingerprint).not.toBe(
      secondReaderQuestionFingerprint({
        ...base,
        question: "What does “that” mean here?",
      }),
    );
  });

  it("withholds dismissed questions and reports how many", () => {
    const questions = [
      {...undefinedTerm, excerpt: "First paragraph."},
      {
        excerpt: "Why notes",
        kind: "repetition" as const,
        paragraph: 1,
        question: "Is this repeated?",
      },
    ];
    const dismissed = new Set([DISMISSED_FINGERPRINT]);
    expect(applyQuestionDismissals(questions, dismissed)).toEqual({
      questions: [questions[1]],
      suppressed: 1,
    });
    expect(applyQuestionDismissals([], dismissed)).toEqual({
      questions: [],
      suppressed: 0,
    });
  });

  it("caps the number of questions one pass can raise", () => {
    const questions = Array.from(
      {length: SECOND_READER_MAX_QUESTIONS + 3},
      (_, index) => ({
        kind: "repetition" as const,
        paragraph: 2,
        question: `Is point ${index + 1} repeated?`,
      }),
    );
    const result = validateSecondReaderQuestions({questions}, draft);
    expect(result.questions).toHaveLength(SECOND_READER_MAX_QUESTIONS);
    expect(result.discarded).toBe(3);
  });

  it("derives a bounded excerpt from the paragraph, never from the model", () => {
    const long = extractSecondReaderDraft(
      `<p>${"word ".repeat(40)}end.</p>`,
    );
    const result = validateSecondReaderQuestions({questions: [
      {kind: "unsupported-claim", paragraph: 1, question: "What supports this?"},
    ]}, long);
    const excerpt = result.questions[0]?.excerpt ?? "";
    expect(excerpt.length).toBeGreaterThan(0);
    expect(excerpt.length).toBeLessThanOrEqual(80);
    expect(long.paragraphs[0]?.text.startsWith(excerpt)).toBe(true);
  });

  it("takes only an object with a questions list", () => {
    for (const raw of [null, "questions", {questions: "none"}, []]) {
      expect(validateSecondReaderQuestions(raw, draft)).toEqual({
        discarded: 0,
        questions: [],
      });
    }
  });
});
