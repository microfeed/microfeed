import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";
import * as z from "zod";

import {escapeHtml} from "./StringUtils";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

/**
 * Proofreading is split in two by design: spelling is checked locally against
 * a dictionary, and grammar/usage arrive from the model as discrete
 * proposals. This module owns the contract both sides share. It never performs
 * I/O, so the same validation runs in the browser and in the Worker.
 */

export const PROOFREADING_CATEGORIES = {
  GRAMMAR: "grammar",
  SPELLING: "spelling",
  TYPO: "typo",
  USAGE: "usage",
} as const;
export type ProofreadingCategory =
  typeof PROOFREADING_CATEGORIES[keyof typeof PROOFREADING_CATEGORIES];

export const PROOFREADING_CATEGORY_LABELS: Record<
  ProofreadingCategory,
  string
> = {
  grammar: "Grammar",
  spelling: "Spelling",
  typo: "Typo",
  usage: "Usage",
};

/**
 * The largest edit distance a spelling or typo replacement may have. A model
 * that proposes a longer replacement is trying to rewrite the sentence, not
 * correct a word, so the proposal is discarded.
 */
export const PROOFREADING_MAX_EDIT_DISTANCE = 2;

export const PROOFREADING_MAX_SOURCE_CHARACTERS = 12_000;
export const PROOFREADING_MAX_PROPOSALS = 50;
export const PROOFREADING_MAX_ORIGINAL_CHARACTERS = 200;
export const PROOFREADING_MAX_REPLACEMENT_CHARACTERS = 200;
export const PROOFREADING_MAX_REASON_CHARACTERS = 400;

export interface ProofreadingProposal {
  category: ProofreadingCategory;
  /** Exact text that must appear once in the source before anything changes. */
  original: string;
  reason: string;
  replacement: string;
}

export const proofreadingProposalSchema = z.object({
  category: z.enum(["grammar", "spelling", "typo", "usage"]),
  original: z.string().min(1).max(PROOFREADING_MAX_ORIGINAL_CHARACTERS),
  reason: z.string().min(1).max(PROOFREADING_MAX_REASON_CHARACTERS),
  replacement: z.string().max(PROOFREADING_MAX_REPLACEMENT_CHARACTERS),
}).meta({id: "ProofreadingProposal"});

export interface ProofreadingRange {
  end: number;
  start: number;
}

/**
 * The text a proofreader may change, plus the ranges it must leave alone.
 * Code, links, quotations, and URLs are excluded; the model never sees them
 * and the validator rejects a proposal that lands inside one of them.
 */
export interface ProofreadingSource {
  excluded: ProofreadingRange[];
  text: string;
}

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "caption",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

/** Whole elements whose text is never offered for change. */
const EXCLUDED_TAGS = new Set([
  "a",
  "blockquote",
  "code",
  "iframe",
  "pre",
  "q",
  "script",
  "style",
  "template",
  "textarea",
]);

/**
 * Broad candidate matcher; `urlRanges` decides whether a bare dotted token is
 * really an address. A scheme, `www.`, or a protocol-relative prefix is always
 * an address; a bare token needs a path, a port, an IP shape, a common suffix,
 * or to be entirely lowercase.
 */
const URL_PATTERN =
  /(?:^|[\s([{<,;:])(?:(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\/\/)[^\s<>"“”‘’]+|(?:(?:[a-z0-9-]+\.)+[a-z]{2,}|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?(?:[/?#][^\s<>"“”‘’]*)?)/giu;
const EMAIL_PATTERN = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/gu;

/**
 * A dotted token with a path, port, scheme, or common public suffix is a URL.
 * Requiring one of those keeps names such as `Node.js` and `Kiran.Brahma` out
 * of the URL mask; without the constraint every dotted word becomes "a URL"
 * and a genuine misspelling is silently ignored.
 */
const COMMON_TLDS = new Set([
  "ai", "app", "at", "au", "be", "biz", "blog", "br", "ca", "ch", "cloud",
  "cn", "co", "com", "de", "design", "dev", "dk", "edu", "es", "fi", "fr",
  "gov", "hk", "ie", "in", "info", "int", "io", "it", "jp", "kr", "life",
  "live", "me", "mil", "mx", "net", "news", "nl", "no", "nz", "online", "org",
  "pl", "pro", "ru", "se", "sg", "site", "store", "studio", "systems", "tech",
  "top", "tw", "uk", "us", "website", "world", "xyz", "za",
]);
const URL_PREFIX = /^[\s([{<,;:]/u;

function isLikelyUrl(value: string): boolean {
  const lower = value.toLocaleLowerCase();
  if (/^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\/\/)/u.test(lower)) return true;
  const trimmed = lower.replace(/[.,;:!?()[\]{}]+$/u, "");
  if (/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?$/u.test(trimmed)) return true;
  if (/[/?#]/u.test(trimmed) || /:\d+$/u.test(trimmed)) return true;
  const tld = trimmed.split(".").pop() ?? "";
  if (COMMON_TLDS.has(tld)) return true;
  // A lowercase dotted token is URL-like even with an uncommon suffix, so a
  // real ccTLD such as `.sh` is never mistaken for a filename. A capitalized
  // token (`Node.js`, `Kiran.Brahma`) is prose or software, not an address.
  return !/[A-Z]/u.test(value);
}

function urlRanges(text: string): ProofreadingRange[] {
  const ranges: ProofreadingRange[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    if (match.index === undefined) continue;
    const raw = match[0];
    const prefixLength = URL_PREFIX.test(raw[0] ?? "") ? 1 : 0;
    const candidate = raw.slice(prefixLength);
    if (!candidate || !isLikelyUrl(candidate)) continue;
    const start = match.index + prefixLength;
    ranges.push({end: start + candidate.length, start});
  }
  return ranges;
}

const CURLY_QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["“", "”"],
  ["‘", "’"],
];
const QUOTE_MAX_CHARACTERS = 4_000;

/** Quill renders a code block as classed divs, not `<pre><code>`. */
const EXCLUDED_CLASSES = new Set([
  "ql-code-block",
  "ql-code-block-container",
]);

function elementAttribute(
  element: DefaultTreeAdapterTypes.Element,
  name: string,
): string | null {
  const attribute = element.attrs.find((entry) => entry.name === name);
  return attribute ? attribute.value : null;
}

function hasExcludedClass(
  element: DefaultTreeAdapterTypes.Element,
): boolean {
  const className = elementAttribute(element, "class");
  if (!className) return false;
  return className
    .split(/\s+/u)
    .some((entry) => EXCLUDED_CLASSES.has(entry));
}

function rangesOverlap(a: ProofreadingRange, b: ProofreadingRange): boolean {
  return a.start < b.end && b.start < a.end;
}

export function mergeRanges(
  ranges: readonly ProofreadingRange[],
): ProofreadingRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: ProofreadingRange[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({end: range.end, start: range.start});
    }
  }
  return merged;
}

function patternRanges(text: string, pattern: RegExp): ProofreadingRange[] {
  const ranges: ProofreadingRange[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index === undefined) continue;
    ranges.push({end: match.index + match[0].length, start: match.index});
  }
  return ranges;
}

/**
 * Every span that reads as quoted material in plain text. A scanner rather
 * than independent regexes, so a quotation spanning paragraphs or containing
 * nested curly quotes is masked as one span instead of leaving its tail
 * exposed.
 */
export function quotedRangesInText(text: string): ProofreadingRange[] {
  const ranges: ProofreadingRange[] = [];
  const curlyStack: Array<{start: number; opener: string}> = [];
  let straightDouble = -1;
  let straightSingle = -1;

  const closeCurly = (closer: string, index: number) => {
    for (let cursor = curlyStack.length - 1; cursor >= 0; cursor -= 1) {
      const entry = curlyStack[cursor]!;
      const pair = CURLY_QUOTE_PAIRS.find(([opener]) => opener === entry.opener);
      if (!pair || pair[1] !== closer) continue;
      ranges.push({end: index + 1, start: entry.start});
      curlyStack.length = cursor;
      return;
    }
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? "";
    if (character === "“" || character === "‘") {
      if (curlyStack.length === 0 ||
          index - (curlyStack[curlyStack.length - 1]?.start ?? index) <
            QUOTE_MAX_CHARACTERS) {
        curlyStack.push({opener: character, start: index});
      }
      continue;
    }
    if (character === "”" || character === "’") {
      // A curly apostrophe inside a single-quoted phrase (“‘It’s fine’”)
      // must not close the quotation early. A closing quote is followed by
      // whitespace, punctuation, or the end of the text, never a letter.
      if (
        character === "’" &&
        /[\p{L}\p{M}]/u.test(text[index + 1] ?? "")
      ) {
        continue;
      }
      closeCurly(character, index);
      continue;
    }
    if (character === '"') {
      if (straightDouble < 0) {
        straightDouble = index;
      } else {
        ranges.push({end: index + 1, start: straightDouble});
        straightDouble = -1;
      }
      continue;
    }
    if (character !== "'") continue;
    const previous = text[index - 1] ?? "";
    const next = text[index + 1] ?? "";
    const opens = (index === 0 || /[\s([{]/u.test(previous)) &&
      !/\s/u.test(next);
    const closes = index === text.length - 1 ||
      /[\s.,;:!?)\]}—–-]/u.test(next);
    if (straightSingle < 0 && opens) {
      straightSingle = index;
    } else if (straightSingle >= 0 && closes) {
      ranges.push({end: index + 1, start: straightSingle});
      straightSingle = -1;
    }
  }

  return mergeRanges(ranges);
}

/**
 * Extract the readable text of an item body and the ranges a proofreader must
 * not touch. The offsets are the only coordinate system this feature uses;
 * callers never map rich-text editor indices onto stored HTML.
 */
export function extractProofreadingText(html: string): ProofreadingSource {
  const fragment = parseFragment(String(html ?? ""));
  let text = "";
  const excluded: ProofreadingRange[] = [];

  const breakLine = () => {
    if (text && !text.endsWith("\n")) text += "\n";
  };
  const separator = () => {
    if (text && !/\s$/u.test(text)) text += " ";
  };

  const visit = (node: ChildNode) => {
    if ("tagName" in node) {
      const tag = node.tagName.toLowerCase();
      if (tag === "br") {
        breakLine();
        return;
      }
      if (EXCLUDED_TAGS.has(tag) || hasExcludedClass(node)) {
        separator();
        const start = text.length;
        for (const child of node.childNodes) visit(child);
        excluded.push({end: text.length, start});
        separator();
        return;
      }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) breakLine();
      for (const child of node.childNodes) visit(child);
      if (isBlock) breakLine();
      return;
    }
    if ("value" in node) text += node.value;
  };

  for (const child of fragment.childNodes) visit(child);

  excluded.push(
    ...urlRanges(text),
    ...patternRanges(text, EMAIL_PATTERN),
    ...quotedRangesInText(text),
  );
  const merged = mergeRanges(excluded);

  return {
    excluded: merged,
    // Keep the offsets stable but hide the excluded text from the model, so a
    // URL or quotation cannot be mistaken for ordinary prose even before the
    // validator runs.
    text: maskRanges(text, merged),
  };
}

function maskRanges(
  text: string,
  ranges: readonly ProofreadingRange[],
): string {
  let masked = text;
  for (const range of ranges) {
    // A code-unit replacement keeps every offset identical to the original.
    const hidden = masked.slice(range.start, range.end).replace(/[^\n]/g, " ");
    masked = masked.slice(0, range.start) + hidden + masked.slice(range.end);
  }
  return masked;
}

export function isRangeExcluded(
  ranges: readonly ProofreadingRange[],
  start: number,
  end: number,
): boolean {
  const candidate = {end, start};
  return ranges.some((range) => rangesOverlap(range, candidate));
}

/** Every exact, non-overlapping occurrence of `needle` in `haystack`. */
export function occurrenceOffsets(
  haystack: string,
  needle: string,
): number[] {
  if (!needle) return [];
  const offsets: number[] = [];
  let index = haystack.indexOf(needle);
  while (index >= 0) {
    offsets.push(index);
    index = haystack.indexOf(needle, index + needle.length);
  }
  return offsets;
}

/**
 * Levenshtein distance over code points, bounded so a long model replacement
 * cannot make this expensive.
 */
export function editDistance(
  left: string,
  right: string,
  limit = Number.POSITIVE_INFINITY,
): number {
  const a = Array.from(left);
  const b = Array.from(right);
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({length: b.length + 1}, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

export function proposalFingerprint(
  proposal: Pick<ProofreadingProposal, "category" | "original" | "replacement">,
): string {
  return [
    proposal.category,
    proposal.original,
    proposal.replacement,
  ].join("\u0000");
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

interface ValidateOptions {
  /** Categories this caller is allowed to accept. Omit to accept all. */
  allowedCategories?: ReadonlySet<ProofreadingCategory>;
  /** Fingerprints the author rejected for this item. */
  rejected?: ReadonlySet<string>;
}

export interface ValidationResult {
  discarded: number;
  proposals: ProofreadingProposal[];
}

/**
 * The single validation boundary for model proposals. A proposal survives only
 * when its original appears exactly once, outside every excluded range, and —
 * for spelling and typo categories — when the replacement is a small edit of
 * the original. Everything else is discarded rather than repaired.
 */
export function validateProofreadingProposals(
  raw: unknown,
  source: ProofreadingSource,
  options: ValidateOptions = {},
): ValidationResult {
  const container = recordValue(raw);
  const candidates = Array.isArray(container?.proposals)
    ? container.proposals
    : [];
  const proposals: ProofreadingProposal[] = [];
  const seen = new Set<string>();
  let discarded = 0;

  for (const candidate of candidates) {
    if (proposals.length >= PROOFREADING_MAX_PROPOSALS) {
      discarded += 1;
      continue;
    }
    const parsed = proofreadingProposalSchema.safeParse(candidate);
    if (!parsed.success) {
      discarded += 1;
      continue;
    }
    const proposal = parsed.data;
    const fingerprint = proposalFingerprint(proposal);
    if (
      proposal.original === proposal.replacement ||
      seen.has(fingerprint) ||
      options.rejected?.has(fingerprint) ||
      (options.allowedCategories !== undefined &&
        !options.allowedCategories.has(proposal.category))
    ) {
      discarded += 1;
      continue;
    }
    if (
      (proposal.category === PROOFREADING_CATEGORIES.SPELLING ||
        proposal.category === PROOFREADING_CATEGORIES.TYPO) &&
      editDistance(
        proposal.original,
        proposal.replacement,
        PROOFREADING_MAX_EDIT_DISTANCE,
      ) > PROOFREADING_MAX_EDIT_DISTANCE
    ) {
      discarded += 1;
      continue;
    }
    const offsets = occurrenceOffsets(source.text, proposal.original);
    if (offsets.length !== 1) {
      discarded += 1;
      continue;
    }
    const start = offsets[0] ?? 0;
    if (isRangeExcluded(
      source.excluded,
      start,
      start + proposal.original.length,
    )) {
      discarded += 1;
      continue;
    }
    seen.add(fingerprint);
    proposals.push(proposal);
  }

  return {discarded, proposals};
}

export type ProofreadingProposalStatus =
  | "ambiguous"
  | "applicable"
  | "excluded"
  | "missing";

/**
 * Raw HTML occurrences that are text content rather than tag names or
 * attribute values. A proposal may only be applied through such an occurrence,
 * because replacing an attribute would change a link or alt text instead of
 * the prose the author is reviewing.
 */
export function rawTextOccurrenceOffsets(
  html: string,
  needle: string,
): number[] {
  if (!needle) return [];
  const offsets: number[] = [];
  let index = html.indexOf(needle);
  while (index >= 0) {
    if (!isInsideHtmlTag(html, index) && !isHtmlEntityAt(html, index)) {
      offsets.push(index);
    }
    index = html.indexOf(needle, index + needle.length);
  }
  return offsets;
}

/**
 * A raw `&` that begins an entity is not the character the author sees; the
 * decoded text contains the character, but a verbatim raw replacement would
 * corrupt the entity. Such a match is a manual fix.
 */
function isHtmlEntityAt(html: string, offset: number): boolean {
  if (html[offset] !== "&") return false;
  return /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/iu.test(
    html.slice(offset, offset + 40),
  );
}

function isInsideHtmlTag(html: string, offset: number): boolean {
  let inTag = false;
  let inComment = false;
  let quote = "";
  for (let index = 0; index < offset; index += 1) {
    if (inComment) {
      if (html.startsWith("-->", index)) {
        inComment = false;
        index += 2;
      }
      continue;
    }
    const character = html[index] ?? "";
    if (inTag) {
      if (quote) {
        if (character === quote) quote = "";
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === ">") {
        inTag = false;
      }
      continue;
    }
    if (html.startsWith("<!--", index)) {
      inComment = true;
      index += 3;
      continue;
    }
    if (character === "<") inTag = true;
  }
  return inTag || inComment || quote !== "" || html[offset] === "<";
}

/**
 * The applicability of every proposal against this HTML. `missing` proposals
 * are stale and are dropped by the editor; `ambiguous` and `excluded` ones are
 * shown as manual fixes. Parsed once so the panel stays linear.
 */
export function proofreadingProposalStatuses(
  html: string,
  proposals: readonly ProofreadingProposal[],
): Map<string, ProofreadingProposalStatus> {
  const source = extractProofreadingText(html);
  const statuses = new Map<string, ProofreadingProposalStatus>();
  for (const proposal of proposals) {
    const fingerprint = proposalFingerprint(proposal);
    const offsets = occurrenceOffsets(source.text, proposal.original);
    if (offsets.length === 0) {
      statuses.set(fingerprint, "missing");
      continue;
    }
    if (offsets.length > 1) {
      statuses.set(fingerprint, "ambiguous");
      continue;
    }
    const start = offsets[0] ?? 0;
    if (isRangeExcluded(
      source.excluded,
      start,
      start + proposal.original.length,
    )) {
      statuses.set(fingerprint, "excluded");
      continue;
    }
    statuses.set(
      fingerprint,
      rawTextOccurrenceOffsets(html, proposal.original).length === 1
        ? "applicable"
        : "ambiguous",
    );
  }
  return statuses;
}

/** Which proposals the editor can apply to this HTML without guessing. */
export function applicableProposalFingerprints(
  html: string,
  proposals: readonly ProofreadingProposal[],
): Set<string> {
  const statuses = proofreadingProposalStatuses(html, proposals);
  return new Set(
    [...statuses.entries()]
      .filter(([, status]) => status === "applicable")
      .map(([fingerprint]) => fingerprint),
  );
}

export type ApplyProposalResult =
  | {applied: true; html: string}
  | {applied: false; reason: "ambiguous" | "excluded" | "missing"};

/**
 * Apply one proposal to stored HTML only when its original appears exactly
 * once in the prose and once as text content in the raw HTML. The replacement
 * is escaped as text: a model that proposes markup cannot inject an element,
 * and a raw match in an attribute is reported instead of applied there.
 */
export function applyProofreadingProposal(
  html: string,
  proposal: Pick<ProofreadingProposal, "original" | "replacement">,
): ApplyProposalResult {
  if (!proposal.original) return {applied: false, reason: "missing"};
  const source = extractProofreadingText(html);
  const offsets = occurrenceOffsets(source.text, proposal.original);
  if (offsets.length === 0) return {applied: false, reason: "missing"};
  if (offsets.length > 1) return {applied: false, reason: "ambiguous"};
  const start = offsets[0] ?? 0;
  if (isRangeExcluded(source.excluded, start, start + proposal.original.length)) {
    return {applied: false, reason: "excluded"};
  }
  const rawTexture = rawTextOccurrenceOffsets(html, proposal.original);
  if (rawTexture.length !== 1) return {applied: false, reason: "ambiguous"};
  const offset = rawTexture[0] ?? 0;
  return {
    applied: true,
    html: html.slice(0, offset) +
      escapeHtml(proposal.replacement) +
      html.slice(offset + proposal.original.length),
  };
}
