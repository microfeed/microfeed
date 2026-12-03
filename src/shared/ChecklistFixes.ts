import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";

import type {
  ChecklistFinding,
  ChecklistFix,
} from "./ChecklistFindings";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

/**
 * Applying a house-style fix is the one place the editor changes stored HTML
 * from a finding. A fix is a verbatim substitution for one reported occurrence:
 * it only touches text nodes, never an attribute, a tag name, or a code block,
 * and it applies at that occurrence's ordinal. That is what keeps a fix-all
 * from rewriting an excepted occurrence, a protected quotation, or a digit a
 * rule deliberately skipped.
 *
 * An ordinal is used instead of surrounding text because the rules see plain
 * text while the applier sees separate text nodes: an occurrence next to an
 * inline element has no matching surrounding text in either view, but its
 * ordinal is still exact.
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

/**
 * Collect the replacements for one field. Occurrences are counted in document
 * order per original, so a fix's ordinal names exactly the occurrence the rule
 * saw. The longest original wins when two fixes overlap.
 */
function collectReplacements(
  text: string,
  ranges: readonly TextRange[],
  fixes: readonly ChecklistFix[],
  escape: boolean,
): Replacement[] {
  const groups = new Map<string, ChecklistFix[]>();
  for (const fix of fixes) {
    if (!fix.original || fix.original === fix.replacement) continue;
    const group = groups.get(fix.original);
    if (group) {
      group.push(fix);
    } else {
      groups.set(fix.original, [fix]);
    }
  }
  const orderedGroups = [...groups.entries()].sort((left, right) =>
    right[0].length - left[0].length
  );
  const ordinals = new Map<string, number>();
  const replacements: Replacement[] = [];

  for (const range of ranges) {
    const segment = text.slice(range.start, range.end);
    for (const [original, group] of orderedGroups) {
      let index = segment.indexOf(original);
      while (index >= 0) {
        const ordinal = ordinals.get(original) ?? 0;
        ordinals.set(original, ordinal + 1);
        const start = range.start + index;
        const end = start + original.length;
        for (const fix of group) {
          if (fix.ordinal !== undefined && fix.ordinal !== ordinal) continue;
          if (replacements.some((entry) =>
            start < entry.end && entry.start < end
          )) {
            continue;
          }
          replacements.push({
            end,
            start,
            text: escape ? escapeReplacementText(fix.replacement) : fix.replacement,
          });
        }
        index = segment.indexOf(original, index + original.length);
      }
    }
  }
  return replacements;
}

function finish(
  text: string,
  replacements: readonly Replacement[],
): ChecklistFixResult {
  if (replacements.length === 0) {
    return {applied: false, html: text, replaced: 0};
  }
  const ordered = [...replacements].sort((left, right) =>
    right.start - left.start
  );
  let result = text;
  for (const replacement of ordered) {
    result = result.slice(0, replacement.start) +
      replacement.text +
      result.slice(replacement.end);
  }
  return {applied: true, html: result, replaced: replacements.length};
}

export function applyChecklistFixes(
  html: string,
  fixes: readonly ChecklistFix[],
): ChecklistFixResult {
  return finish(
    html,
    collectReplacements(html, textRanges(html), fixes, true),
  );
}

/**
 * The same substitution rules for a plain-text field such as the title. There
 * is no markup to protect, so the field is one text range and the replacement
 * is inserted literally.
 */
export function applyChecklistTextFixes(
  text: string,
  fixes: readonly ChecklistFix[],
): ChecklistFixResult {
  return finish(
    text,
    collectReplacements(text, [{end: text.length, start: 0}], fixes, false),
  );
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
