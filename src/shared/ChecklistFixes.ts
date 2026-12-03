import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

/**
 * Applying a house-style fix is the one place the editor changes stored HTML
 * from a finding. A fix is a verbatim substitution, and it only touches text
 * nodes: never an attribute, a tag name, or a code block. A substitution whose
 * text is not present verbatim (for example, it is stored as an HTML entity or
 * spans inline formatting) is reported as not applied rather than repaired.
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

export interface ChecklistTextFix {
  original: string;
  replacement: string;
}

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
        // The longest substitution wins when two fixes overlap.
        if (!replacements.some((entry) =>
          start < entry.end && entry.start < end
        )) {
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
  let result = text;
  let replaced = 0;
  const ordered = [...fixes].sort((left, right) =>
    right.original.length - left.original.length
  );
  for (const fix of ordered) {
    if (!fix.original || fix.original === fix.replacement) continue;
    const parts = result.split(fix.original);
    if (parts.length <= 1) continue;
    replaced += parts.length - 1;
    result = parts.join(fix.replacement);
  }
  return {applied: replaced > 0, html: result, replaced};
}
