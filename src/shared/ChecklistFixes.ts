import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";

import {
  occurrenceContext,
  type ChecklistFinding,
  type ChecklistFix,
} from "./ChecklistFindings";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

/**
 * Applying a house-style fix is the one place the editor changes stored HTML
 * from a finding. A fix is a verbatim substitution for one reported occurrence:
 * it only touches text nodes, never an attribute, a tag name, or a code block,
 * and its context must match before anything changes. That is what keeps a
 * fix-all from rewriting an excepted occurrence, a protected quotation, or a
 * digit a rule deliberately skipped.
 *
 * A substitution whose text is not present verbatim (for example, it is stored
 * as an HTML entity or spans inline formatting) is reported as not applied
 * rather than repaired.
 */

const EXCLUDED_TAGS = new Set([
  "code",
  "pre",
  "script",
  "style",
  "textarea",
]);

/** Quill renders a code block as classed divs, not `<pre><code>`. */
const EXCLUDED_CLASSES = new Set([
  "ql-code-block",
  "ql-code-block-container",
]);

/**
 * The fix value and the apply input are the same shape; this alias keeps the
 * call sites readable without introducing a second contract.
 */
export type ChecklistTextFix = ChecklistFix;

export interface ChecklistFixResult {
  applied: boolean;
  html: string;
  replaced: number;
}

interface TextRange {
  end: number;
  start: number;
}

interface Replacement {
  end: number;
  start: number;
  text: string;
}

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

function textRanges(html: string): TextRange[] {
  const fragment = parseFragment(html, {sourceCodeLocationInfo: true});
  const ranges: TextRange[] = [];

  const visit = (node: ChildNode, blocked: boolean) => {
    if ("tagName" in node) {
      const tag = node.tagName.toLowerCase();
      const nextBlocked = blocked || EXCLUDED_TAGS.has(tag) ||
        hasExcludedClass(node);
      for (const child of node.childNodes) visit(child, nextBlocked);
      return;
    }
    if (!("value" in node) || blocked) return;
    const location = node.sourceCodeLocation;
    if (!location || location.endOffset <= location.startOffset) return;
    ranges.push({end: location.endOffset, start: location.startOffset});
  };

  for (const child of fragment.childNodes) visit(child, false);
  return ranges;
}

/** Only characters that would change the markup are escaped; quotes are text. */
function escapeReplacementText(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}

function contextMatches(
  fix: ChecklistTextFix,
  text: string,
  start: number,
  length: number,
): boolean {
  return fix.context === undefined ||
    occurrenceContext(text, start, length) === fix.context;
}

export function applyChecklistFixes(
  html: string,
  fixes: readonly ChecklistTextFix[],
): ChecklistFixResult {
  const ranges = textRanges(html);
  const replacements: Replacement[] = [];
  const ordered = [...fixes].sort((left, right) =>
    right.original.length - left.original.length
  );

  for (const fix of ordered) {
    if (!fix.original || fix.original === fix.replacement) continue;
    for (const range of ranges) {
      const segment = html.slice(range.start, range.end);
      let index = segment.indexOf(fix.original);
      while (index >= 0) {
        const start = range.start + index;
        const end = start + fix.original.length;
        if (
          contextMatches(fix, segment, index, fix.original.length) &&
          // The longest substitution wins when two fixes overlap.
          !replacements.some((entry) =>
            start < entry.end && entry.start < end
          )
        ) {
          replacements.push({
            end,
            start,
            text: escapeReplacementText(fix.replacement),
          });
        }
        index = segment.indexOf(fix.original, index + fix.original.length);
      }
    }
  }

  if (replacements.length === 0) {
    return {applied: false, html, replaced: 0};
  }
  replacements.sort((left, right) => right.start - left.start);
  let result = html;
  for (const replacement of replacements) {
    result = result.slice(0, replacement.start) +
      replacement.text +
      result.slice(replacement.end);
  }
  return {applied: true, html: result, replaced: replacements.length};
}

/**
 * The same substitution rules for a plain-text field such as the title. There
 * is no markup to protect, so the replacement is inserted literally.
 */
export function applyChecklistTextFixes(
  text: string,
  fixes: readonly ChecklistTextFix[],
): ChecklistFixResult {
  const replacements: Replacement[] = [];
  const ordered = [...fixes].sort((left, right) =>
    right.original.length - left.original.length
  );
  for (const fix of ordered) {
    if (!fix.original || fix.original === fix.replacement) continue;
    let index = text.indexOf(fix.original);
    while (index >= 0) {
      const end = index + fix.original.length;
      if (
        contextMatches(fix, text, index, fix.original.length) &&
        !replacements.some((entry) => index < entry.end && entry.start < end)
      ) {
        replacements.push({end, start: index, text: fix.replacement});
      }
      index = text.indexOf(fix.original, index + fix.original.length);
    }
  }
  if (replacements.length === 0) {
    return {applied: false, html: text, replaced: 0};
  }
  replacements.sort((left, right) => right.start - left.start);
  let result = text;
  for (const replacement of replacements) {
    result = result.slice(0, replacement.start) +
      replacement.text +
      result.slice(replacement.end);
  }
  return {applied: true, html: result, replaced: replacements.length};
}

export interface ChecklistFieldValues {
  body: string;
  title: string;
}

export interface ChecklistFindingFixResult {
  body?: string;
  replaced: number;
  title?: string;
}

/**
 * Apply the fixes carried by a convention's findings in one edit. Only the
 * fields that actually changed are returned, so the editor never overwrites an
 * untouched field with a stale value.
 */
export function applyChecklistFindingFixes(
  values: ChecklistFieldValues,
  findings: readonly ChecklistFinding[],
): ChecklistFindingFixResult {
  const fixesFor = (field: ChecklistFinding["field"]) =>
    findings
      .filter((finding) => finding.field === field && finding.fix)
      .map((finding) => finding.fix!);
  const body = applyChecklistFixes(values.body, fixesFor("description"));
  const title = applyChecklistTextFixes(values.title, fixesFor("title"));
  return {
    ...(body.applied ? {body: body.html} : {}),
    replaced: body.replaced + title.replaced,
    ...(title.applied ? {title: title.html} : {}),
  };
}
