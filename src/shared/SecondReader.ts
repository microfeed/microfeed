import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import * as z from "zod";

import {
  HTML_BLOCK_TAGS,
  HTML_NON_PROSE_TAGS,
  elementHasNonProseClass,
} from "./HtmlProse";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

/**
 * The second reader is the one AI capability that must be structurally unable
 * to write. Its result is a list of questions, and a question carries no field
 * that could be applied to the document: a kind, a paragraph anchor, and
 * interrogative text. This module owns that contract and the pure validation
 * both the Worker and the browser rely on. It never performs I/O.
 */

export const SECOND_READER_QUESTION_KINDS = [
  "unsupported-claim",
  "undefined-term",
  "repetition",
  "structural-gap",
] as const;
export type SecondReaderQuestionKind =
  typeof SECOND_READER_QUESTION_KINDS[number];

export const SECOND_READER_KIND_LABELS: Record<
  SecondReaderQuestionKind,
  string
> = {
  repetition: "Repetition",
  "structural-gap": "Structural gap",
  "undefined-term": "Undefined term",
  "unsupported-claim": "Unsupported claim",
};

export const SECOND_READER_KIND_DESCRIPTIONS: Record<
  SecondReaderQuestionKind,
  string
> = {
  repetition: "Repeats something said earlier.",
  "structural-gap": "The structure promises something it does not deliver.",
  "undefined-term": "Introduces a term and never defines it.",
  "unsupported-claim": "Makes a claim without support.",
};

export const SECOND_READER_MAX_SOURCE_CHARACTERS = 12_000;
export const SECOND_READER_MAX_QUESTIONS = 20;
export const SECOND_READER_MAX_QUESTION_CHARACTERS = 400;
export const SECOND_READER_MAX_EXCERPT_CHARACTERS = 80;

/** One readable block of the draft, numbered from one in document order. */
export interface SecondReaderParagraph {
  index: number;
  text: string;
}

export interface SecondReaderDraft {
  paragraphs: SecondReaderParagraph[];
  /** Every paragraph joined by a blank line; the text a question refers to. */
  text: string;
}

/** The three fields a question is identified by, apart from its excerpt. */
export interface SecondReaderQuestionAnchor {
  kind: SecondReaderQuestionKind;
  /** One-based position in `SecondReaderDraft.paragraphs`. */
  paragraph: number;
  question: string;
}

export interface SecondReaderQuestion extends SecondReaderQuestionAnchor {
  /**
   * Verbatim opening of the anchored paragraph, derived from the draft rather
   * than supplied by the model. It lets the editor find the paragraph without
   * trusting an offset into rich-text HTML.
   */
  excerpt: string;
}

export const secondReaderModelQuestionSchema = z.object({
  kind: z.enum(SECOND_READER_QUESTION_KINDS),
  paragraph: z.number().int().min(1),
  question: z.string().min(1).max(SECOND_READER_MAX_QUESTION_CHARACTERS),
}).strict().meta({id: "SecondReaderQuestion"});

/**
 * Elements whose text is not prose the reader should ask about. Inline
 * `<code>` stays in the paragraph because the visual editor renders it in the
 * sentence the author reads; block code is excluded by `<pre>` and the Quill
 * code-block classes.
 */
export const SECOND_READER_EXCLUDED_TAGS: ReadonlySet<string> = new Set([
  ...HTML_NON_PROSE_TAGS,
  "noscript",
]);

/** Separates one rendered paragraph from the next while text is collected. */
export const SECOND_READER_PARAGRAPH_BOUNDARY = "\u0000";

/** The shape of the digest that scopes a dismissal to one draft. */
export const SECOND_READER_DRAFT_HASH_PATTERN = /^[0-9a-f]{64}$/u;

function normalizeText(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * Paragraph blocks are separated by a sentinel so a text node that happens to
 * contain a newline cannot split a paragraph. Nested blocks (`<blockquote><p>`)
 * produce empty segments, which are dropped.
 */
function paragraphTexts(html: string): string[] {
  const fragment = parseFragment(String(html ?? ""));
  let text = "";
  const boundary = () => {
    if (text && !text.endsWith(SECOND_READER_PARAGRAPH_BOUNDARY)) {
      text += SECOND_READER_PARAGRAPH_BOUNDARY;
    }
  };
  const separator = () => {
    if (text && !/[\s\u0000]$/u.test(text)) text += " ";
  };

  const visit = (node: ChildNode) => {
    if ("tagName" in node) {
      const tag = node.tagName.toLowerCase();
      if (SECOND_READER_EXCLUDED_TAGS.has(tag) || elementHasNonProseClass(node)) {
        separator();
        return;
      }
      const isBlock = HTML_BLOCK_TAGS.has(tag);
      if (isBlock) boundary();
      for (const child of node.childNodes) visit(child);
      if (isBlock) boundary();
      return;
    }
    if ("value" in node) text += node.value;
  };

  for (const child of fragment.childNodes) visit(child);

  return text
    .split(SECOND_READER_PARAGRAPH_BOUNDARY)
    .map(normalizeText)
    .filter(Boolean);
}

/**
 * Extract the prose paragraphs a question can be anchored to. Code, scripts,
 * and media-only blocks contribute no paragraph, so their positions never
 * shift the numbering of the prose around them.
 */
export function extractSecondReaderDraft(html: string): SecondReaderDraft {
  const paragraphs = paragraphTexts(html).map((text, index) => ({
    index: index + 1,
    text,
  }));
  return {
    paragraphs,
    text: paragraphs.map((paragraph) => paragraph.text).join("\n\n"),
  };
}

/**
 * Keep a request inside the model's context by taking whole paragraphs only.
 * A first paragraph that alone exceeds the budget is clipped at a word
 * boundary rather than dropped, so a question can still be anchored to it;
 * once the budget is spent, later paragraphs are not sent. The full draft still
 * drives the content hash, so any edit invalidates the cached questions even
 * when it falls past the part the model saw.
 */
export function boundSecondReaderDraft(
  draft: SecondReaderDraft,
  max = SECOND_READER_MAX_SOURCE_CHARACTERS,
): {draft: SecondReaderDraft; truncated: boolean} {
  if (draft.text.length <= max) return {draft, truncated: false};
  const paragraphs: SecondReaderParagraph[] = [];
  let text = "";
  for (const paragraph of draft.paragraphs) {
    const next = text ? `${text}\n\n${paragraph.text}` : paragraph.text;
    if (next.length > max) {
      if (paragraphs.length === 0) {
        const clipped = clipParagraph(paragraph.text, max);
        paragraphs.push({index: paragraph.index, text: clipped});
        text = clipped;
      }
      break;
    }
    paragraphs.push(paragraph);
    text = next;
  }
  return {
    draft: {paragraphs, text},
    truncated: text.length < draft.text.length,
  };
}

function clipParagraph(text: string, max: number): string {
  const clipped = text.slice(0, max);
  const boundary = clipped.search(/\s\S*$/u);
  return (boundary > 0 ? clipped.slice(0, boundary) : clipped).trim();
}

/** The draft opening the editor searches for when a question is selected. */
export function secondReaderExcerpt(
  text: string,
  max = SECOND_READER_MAX_EXCERPT_CHARACTERS,
): string {
  const characters = Array.from(text);
  if (characters.length <= max) return text;
  const clipped = characters.slice(0, max).join("");
  const boundary = clipped.search(/\s\S*$/u);
  return (boundary > 20 ? clipped.slice(0, boundary) : clipped).trim();
}

export function normalizeSecondReaderQuestion(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

/**
 * A question is one interrogative sentence. Prose smuggled into the question
 * field would end in a statement, and a second question mark means the model
 * bundled several observations into one anchor; both are rejected rather than
 * repaired, because under-reporting is the safer default.
 */
export function isSecondReaderQuestionInterrogative(value: string): boolean {
  const question = normalizeSecondReaderQuestion(value);
  if (!question.endsWith("?")) return false;
  return question.indexOf("?") === question.length - 1;
}

export function secondReaderQuestionFingerprint(
  question: SecondReaderQuestionAnchor,
): string {
  return [
    question.kind,
    String(question.paragraph),
    normalizeSecondReaderQuestion(question.question),
  ].join("\u0000");
}

/**
 * Remove the questions the author dismissed for this draft and say how many
 * were withheld. A dismissal is scoped to the draft hash by the caller, so the
 * same question in a different draft is still raised.
 */
export function applyQuestionDismissals(
  questions: readonly SecondReaderQuestion[],
  dismissed: ReadonlySet<string>,
): {questions: SecondReaderQuestion[]; suppressed: number} {
  const retained = questions.filter(
    (question) =>
      !dismissed.has(secondReaderQuestionFingerprint(question)),
  );
  return {
    questions: retained,
    suppressed: questions.length - retained.length,
  };
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

export interface SecondReaderValidationResult {
  discarded: number;
  questions: SecondReaderQuestion[];
}

export interface SecondReaderValidationOptions {
  /** Fingerprints the author dismissed for this exact draft. */
  dismissed?: ReadonlySet<string>;
}

/**
 * The single validation boundary for model questions. A question survives only
 * when it is an interrogative sentence anchored to a paragraph that was sent,
 * carries no field beyond the three the contract names, and was not already
 * dismissed for this draft. The excerpt is always taken from the draft text.
 */
export function validateSecondReaderQuestions(
  raw: unknown,
  draft: SecondReaderDraft,
  options: SecondReaderValidationOptions = {},
): SecondReaderValidationResult {
  const container = recordValue(raw);
  const candidates = Array.isArray(container?.questions)
    ? container.questions
    : [];
  const questions: SecondReaderQuestion[] = [];
  const seen = new Set<string>();
  let discarded = 0;

  for (const candidate of candidates) {
    if (questions.length >= SECOND_READER_MAX_QUESTIONS) {
      discarded += 1;
      continue;
    }
    const parsed = secondReaderModelQuestionSchema.safeParse(candidate);
    if (!parsed.success) {
      discarded += 1;
      continue;
    }
    const question = normalizeSecondReaderQuestion(parsed.data.question);
    if (!isSecondReaderQuestionInterrogative(question)) {
      discarded += 1;
      continue;
    }
    const paragraph = draft.paragraphs[parsed.data.paragraph - 1];
    if (!paragraph || paragraph.index !== parsed.data.paragraph) {
      discarded += 1;
      continue;
    }
    const anchor: SecondReaderQuestionAnchor = {
      kind: parsed.data.kind,
      paragraph: parsed.data.paragraph,
      question,
    };
    const fingerprint = secondReaderQuestionFingerprint(anchor);
    if (seen.has(fingerprint) || options.dismissed?.has(fingerprint)) {
      discarded += 1;
      continue;
    }
    seen.add(fingerprint);
    questions.push({
      ...anchor,
      excerpt: secondReaderExcerpt(paragraph.text),
    });
  }

  return {discarded, questions};
}
