import type {DefaultTreeAdapterTypes} from "parse5";

/**
 * The block-level vocabulary shared by the admin features that read prose out
 * of HTML. Each feature composes its own exclusion set and walks the tree in
 * the shape it needs; this module owns the tag names they share, so the sets
 * cannot disagree about which elements exist.
 */

export const HTML_BLOCK_TAGS: ReadonlySet<string> = new Set([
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

/**
 * Elements whose text is never prose. Inline `<code>` is deliberately absent:
 * it is part of the rendered sentence, and a feature that must exclude it adds
 * it to its own set.
 */
export const HTML_NON_PROSE_TAGS: ReadonlySet<string> = new Set([
  "iframe",
  "pre",
  "script",
  "style",
  "template",
  "textarea",
]);

/** Quill renders a code block as classed divs, not `<pre><code>`. */
export const HTML_NON_PROSE_CLASSES: ReadonlySet<string> = new Set([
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

export function elementHasNonProseClass(
  element: DefaultTreeAdapterTypes.Element,
): boolean {
  const className = elementAttribute(element, "class");
  if (!className) return false;
  return className
    .split(/\s+/u)
    .some((entry) => HTML_NON_PROSE_CLASSES.has(entry));
}
