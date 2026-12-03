import * as z from "zod";

import {
  HOUSE_STYLE_CONVENTIONS,
  HOUSE_STYLE_RULE_IDS,
  type HouseStyleConvention,
} from "./HouseStyle";

/**
 * One finding shape, shared by every checklist rule and by the house-style
 * rules. Keeping the value type in its own module lets the pure rule core and
 * the style rule set agree without one importing the other's implementation.
 */

export const CHECKLIST_SEVERITIES = {
  BLOCK: "block",
  WARN: "warn",
} as const;
export type ChecklistSeverity =
  typeof CHECKLIST_SEVERITIES[keyof typeof CHECKLIST_SEVERITIES];

export const CHECKLIST_FIELDS = [
  "title",
  "description",
  "seo.description",
  "seo.slug",
  "categories",
  "series.series_number",
  "date_published",
] as const;
export type ChecklistField = typeof CHECKLIST_FIELDS[number];

const CHECKLIST_BASE_RULES = [
  "repeated-words",
  "stray-whitespace",
  "missing-title",
  "missing-description",
  "missing-category",
  "missing-series-number",
  "heading-skip",
  "slug-collision",
  "broken-internal-link",
  "missing-image-alt",
  "placeholder-text",
  "future-publish-date",
] as const;

/**
 * The rule ids a finding may carry. House-style ids come from one typed map so
 * a new convention cannot be added to the rules without entering this
 * contract. `straight-quotes` is retained only so an override recorded before
 * house style became typed settings can still be read and displayed.
 */
export const CHECKLIST_RULES = [
  ...CHECKLIST_BASE_RULES,
  ...HOUSE_STYLE_RULE_IDS,
  "straight-quotes",
] as const;
export type ChecklistRule = typeof CHECKLIST_RULES[number];

export interface ChecklistFix {
  /**
   * The zero-based occurrence of `original` in the field. Without it, the fix
   * would have to replace every identical occurrence, including one the author
   * excepted or one a rule deliberately skipped (a date, a quotation, or a
   * link). An ordinal survives inline formatting, where a surrounding-text
   * context would not.
   */
  ordinal?: number;
  /** Exact text that must appear in the stored field before the fix applies. */
  original: string;
  replacement: string;
}

/** The occurrence key an allowed exception records for a style finding. */
export interface ChecklistStyleException {
  context: string;
  field: ChecklistField;
  original: string;
  rule: ChecklistRule;
}

export interface ChecklistFinding {
  field: ChecklistField;
  message: string;
  rule: ChecklistRule;
  severity: ChecklistSeverity;
  /** Present on house-style findings; names the setting that produced it. */
  convention?: HouseStyleConvention;
  /** A mechanical, verbatim replacement for this occurrence. */
  fix?: ChecklistFix;
  /** Stable key the editor records when the author allows this occurrence. */
  exceptionKey?: {context: string; original: string};
}

/**
 * An exception key is a bounded prefix, not the whole span: a long quoted
 * paragraph still gets a stable key without making the API contract carry an
 * unbounded string. A fix, by contrast, must be the exact full substitution, so
 * an over-long span is reported for manual correction instead.
 */
export const STYLE_EXCEPTION_KEY_CHARACTERS = 200;
export const STYLE_MAX_FIX_CHARACTERS = 500;
const CONTEXT_CHARACTERS = 24;

export function styleExceptionKey(original: string): string {
  return original.slice(0, STYLE_EXCEPTION_KEY_CHARACTERS);
}

/**
 * The occurrence key the rules, exceptions, and the fix applier all use. It is
 * bounded to the containing line, because a fix is applied to one text node
 * and a context that crossed a block boundary could never match the same
 * occurrence there.
 */
export function occurrenceContext(
  text: string,
  start: number,
  length: number,
): string {
  const lineStart = text.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const lineEnd = text.indexOf("\n", start + length);
  const before = text.slice(Math.max(lineStart, start - CONTEXT_CHARACTERS), start);
  const afterEnd = lineEnd < 0 ? text.length : lineEnd;
  const after = text.slice(
    start + length,
    Math.min(afterEnd, start + length + CONTEXT_CHARACTERS),
  );
  return `${before}\u0000${after}`;
}

/**
 * The stored exception key: the surrounding line plus the occurrence ordinal.
 * The context keeps an exception stable across unrelated edits; the ordinal
 * separates otherwise identical occurrences (two identical short paragraphs,
 * or two identical headings) that the context alone cannot tell apart.
 */
export function occurrenceKey(
  text: string,
  start: number,
  length: number,
  ordinal: number,
): string {
  return `${occurrenceContext(text, start, length)}\u0000#${ordinal}`;
}

export const checklistFindingSchema = z.object({
  convention: z.enum(HOUSE_STYLE_CONVENTIONS).optional(),
  exceptionKey: z.object({
    context: z.string().max(200),
    original: z.string().min(1).max(STYLE_EXCEPTION_KEY_CHARACTERS),
  }).optional(),
  field: z.enum(CHECKLIST_FIELDS),
  fix: z.object({
    ordinal: z.number().int().nonnegative().optional(),
    original: z.string().min(1).max(STYLE_MAX_FIX_CHARACTERS),
    replacement: z.string().max(STYLE_MAX_FIX_CHARACTERS),
  }).optional(),
  message: z.string().min(1).max(500),
  rule: z.enum(CHECKLIST_RULES),
  severity: z.enum(["block", "warn"]),
}).meta({id: "ChecklistFinding"});
