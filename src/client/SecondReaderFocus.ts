import {
  parseFragment,
  type DefaultTreeAdapterTypes,
} from "parse5";

import {
  HTML_BLOCK_TAGS,
  HTML_NON_PROSE_CLASSES,
  elementHasNonProseClass,
} from "@/shared/HtmlProse";
import {
  SECOND_READER_EXCLUDED_TAGS,
  SECOND_READER_PARAGRAPH_BOUNDARY,
  type SecondReaderQuestion,
} from "@/shared/SecondReader";

type ChildNode = DefaultTreeAdapterTypes.ChildNode;

const BLOCK_SELECTOR =
  "p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,dd,dt";

interface TextPosition {
  node: Text;
  offset: number;
}

interface RenderedChar {
  char: string;
  position?: TextPosition;
}

interface RenderedParagraph {
  chars: RenderedChar[];
  text: string;
}

function hasNonProseClass(element: Element): boolean {
  return [...HTML_NON_PROSE_CLASSES].some((name) =>
    element.classList.contains(name)
  );
}

function appendChar(
  chars: RenderedChar[],
  char: string,
  position?: TextPosition,
): void {
  if (/\s/u.test(char)) {
    const previous = chars[chars.length - 1];
    if (!previous || previous.char === " " || previous.char === SECOND_READER_PARAGRAPH_BOUNDARY) {
      return;
    }
    chars.push({char: " "});
    return;
  }
  chars.push({char, position});
}

function appendBoundary(chars: RenderedChar[]): void {
  if (chars[chars.length - 1]?.char !== SECOND_READER_PARAGRAPH_BOUNDARY) {
    chars.push({char: SECOND_READER_PARAGRAPH_BOUNDARY});
  }
}

/**
 * Walk a rendered editor exactly as the server walks stored HTML: block
 * boundaries split paragraphs, whitespace collapses, and non-prose elements
 * contribute nothing. This gives the paragraph anchor a stable position in the
 * visual editor without trusting an offset into rich-text internals.
 */
function collectRenderedChars(node: Node, chars: RenderedChar[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.nodeValue ?? "";
    for (let offset = 0; offset < value.length; offset += 1) {
      appendChar(chars, value[offset] ?? "", {
        node: node as Text,
        offset,
      });
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (SECOND_READER_EXCLUDED_TAGS.has(tag) || hasNonProseClass(element)) {
    // Mirror the server extractor: text on either side of a skipped element
    // stays two words rather than fusing into one.
    appendChar(chars, " ");
    return;
  }
  const isBlock = HTML_BLOCK_TAGS.has(tag);
  if (isBlock) appendBoundary(chars);
  for (const child of Array.from(element.childNodes)) {
    collectRenderedChars(child, chars);
  }
  if (isBlock) appendBoundary(chars);
}

function splitParagraphs(chars: readonly RenderedChar[]): RenderedParagraph[] {
  const paragraphs: RenderedParagraph[] = [];
  let current: RenderedChar[] = [];
  const flush = () => {
    while (current[0]?.char === " ") current.shift();
    while (current[current.length - 1]?.char === " ") current.pop();
    if (current.length > 0) {
      paragraphs.push({
        chars: current,
        text: current.map((entry) => entry.char).join(""),
      });
    }
    current = [];
  };
  for (const entry of chars) {
    if (entry.char === SECOND_READER_PARAGRAPH_BOUNDARY) {
      flush();
    } else {
      current.push(entry);
    }
  }
  flush();
  return paragraphs;
}

function placeCaret(
  root: HTMLElement,
  paragraph: RenderedParagraph,
  charIndex: number,
): boolean {
  const anchored = paragraph.chars
    .slice(charIndex)
    .find((entry) => entry.position) ??
    paragraph.chars.find((entry) => entry.position);
  if (!anchored?.position) return false;
  const block = anchored.position.node.parentElement?.closest(BLOCK_SELECTOR) ??
    root;
  if (!root.contains(block)) return false;

  root.focus({preventScroll: true});
  const range = block.ownerDocument.createRange();
  range.setStart(anchored.position.node, anchored.position.offset);
  range.collapse(true);
  const selection = block.ownerDocument.defaultView?.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  block.scrollIntoView({block: "center"});
  return true;
}

/**
 * Place the caret at the anchored paragraph in the visual editor. The anchor
 * number decides which paragraph is meant when the same opening sentence
 * appears more than once; the excerpt only confirms the mapping and provides a
 * fallback when the draft has changed since the questions were asked.
 */
function focusRichEditorParagraph(
  question: Pick<SecondReaderQuestion, "excerpt" | "paragraph">,
): boolean {
  const root = document.querySelector<HTMLElement>(
    ".admin-rich-editor .ql-editor",
  );
  if (!root) return false;
  const chars: RenderedChar[] = [];
  collectRenderedChars(root, chars);
  const paragraphs = splitParagraphs(chars);

  const anchored = paragraphs[question.paragraph - 1];
  if (anchored && anchored.text.includes(question.excerpt)) {
    return placeCaret(root, anchored, 0);
  }
  for (const paragraph of paragraphs) {
    const index = paragraph.text.indexOf(question.excerpt);
    if (index >= 0) return placeCaret(root, paragraph, index);
  }
  return false;
}

interface SourceParagraph {
  end: number;
  start: number;
  text: string;
}

/**
 * The raw-source offsets of each paragraph. parse5 reports where every text
 * node sits in the source, so an entity or inline tag inside a word cannot
 * prevent the paragraph from being found, and the indices match the paragraphs
 * the model was given.
 */
function sourceParagraphs(html: string): SourceParagraph[] {
  const fragment = parseFragment(html, {sourceCodeLocationInfo: true});
  const paragraphs: SourceParagraph[] = [];
  let start: number | undefined;
  let end: number | undefined;
  let text = "";

  const boundary = () => {
    if (start !== undefined && end !== undefined && text.trim()) {
      paragraphs.push({
        end,
        start,
        text: text.replace(/\s+/gu, " ").trim(),
      });
    }
    start = undefined;
    end = undefined;
    text = "";
  };

  const visit = (node: ChildNode) => {
    if ("tagName" in node) {
      const tag = node.tagName.toLowerCase();
      if (
        SECOND_READER_EXCLUDED_TAGS.has(tag) ||
        elementHasNonProseClass(node)
      ) {
        if (text && !text.endsWith(" ")) text += " ";
        return;
      }
      const isBlock = HTML_BLOCK_TAGS.has(tag);
      if (isBlock) boundary();
      for (const child of node.childNodes) visit(child);
      if (isBlock) boundary();
      return;
    }
    if (!("value" in node) || !node.sourceCodeLocation) return;
    const value = node.value;
    const leading = value.length - value.trimStart().length;
    const trailing = value.length - value.trimEnd().length;
    if (value.trim()) {
      if (start === undefined) {
        start = node.sourceCodeLocation.startOffset + leading;
      }
      end = node.sourceCodeLocation.endOffset - trailing;
    }
    text += value;
  };

  for (const child of fragment.childNodes) visit(child);
  boundary();
  return paragraphs;
}

/**
 * HTML source mode shows tags around the prose, so the anchored paragraph is
 * located through the parsed source rather than by searching for decoded words
 * in raw HTML.
 */
function focusSourceEditorParagraph(
  question: Pick<SecondReaderQuestion, "excerpt" | "paragraph">,
): boolean {
  const textarea = document.querySelector<HTMLTextAreaElement>(
    ".admin-rich-editor textarea",
  );
  if (!textarea) return false;
  const paragraphs = sourceParagraphs(textarea.value);
  const anchored = paragraphs[question.paragraph - 1];
  const target = anchored?.text.includes(question.excerpt)
    ? anchored
    : paragraphs.find((paragraph) => paragraph.text.includes(question.excerpt));
  textarea.focus({preventScroll: true});
  textarea.scrollIntoView({block: "center"});
  if (!target) return false;
  textarea.setSelectionRange(target.start, target.end);
  return true;
}

/**
 * Move the author from a second-reader question to the paragraph it concerns.
 * The editor has two surfaces; whichever one is showing is searched for the
 * verbatim anchor the server derived from the draft.
 */
export function focusSecondReaderParagraph(
  question: Pick<SecondReaderQuestion, "excerpt" | "paragraph">,
): boolean {
  return focusRichEditorParagraph(question) ||
    focusSourceEditorParagraph(question);
}
