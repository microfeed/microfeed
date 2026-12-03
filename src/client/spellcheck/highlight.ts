import {
  isRangeExcluded,
  quotedRangesInText,
} from "@/shared/Proofreading";

const HIGHLIGHT_NAME = "microfeed-spelling";
const WORD_PATTERN = /[\p{L}\p{M}]+(?:[.'’\u2010-\u2015-][\p{L}\p{M}]+)*/gu;
const EXCLUDED_ANCESTOR = "code, pre, a, blockquote, q, .ql-code-block-container";
interface HighlightRegistry {
  delete(name: string): void;
  set(name: string, highlight: unknown): void;
}

interface HighlightConstructor {
  new (...ranges: Range[]): unknown;
}

function highlightRegistry(): HighlightRegistry | undefined {
  const css = (globalThis as {
    CSS?: {highlights?: HighlightRegistry};
  }).CSS;
  return css?.highlights;
}

function highlightConstructor(): HighlightConstructor | undefined {
  return (globalThis as unknown as {Highlight?: HighlightConstructor}).Highlight;
}

/**
 * Underline misspellings with the CSS Custom Highlight API, which draws over
 * the text without touching the document. Returning silently when the API is
 * unavailable keeps the editor usable in older browsers; the suggestions panel
 * still lists every misspelling.
 */
export function highlightSpellingWords(
  root: HTMLElement,
  words: readonly string[],
): void {
  const registry = highlightRegistry();
  const Highlight = highlightConstructor();
  if (!registry || !Highlight) return;
  registry.delete(HIGHLIGHT_NAME);
  if (words.length === 0) return;

  const wanted = new Set(words.map((word) => word.toLocaleLowerCase()));
  const ranges: Range[] = [];
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || element.closest(EXCLUDED_ANCESTOR)) continue;
    const text = node.nodeValue ?? "";
    const quotes = quotedRangesInText(text);
    for (const match of text.matchAll(WORD_PATTERN)) {
      const index = match.index ?? 0;
      if (!wanted.has(match[0].toLocaleLowerCase())) continue;
      if (isRangeExcluded(quotes, index, index + match[0].length)) continue;
      const range = root.ownerDocument.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + match[0].length);
      ranges.push(range);
    }
  }
  if (ranges.length > 0) {
    registry.set(HIGHLIGHT_NAME, new Highlight(...ranges));
  }
}

export function clearSpellingHighlights(): void {
  highlightRegistry()?.delete(HIGHLIGHT_NAME);
}
