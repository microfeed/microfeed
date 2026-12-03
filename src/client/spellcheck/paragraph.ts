const BLOCK_SELECTOR =
  "p, li, h1, h2, h3, h4, h5, h6, blockquote, figcaption, dt, dd, td, th, .ql-code-block-container";

/**
 * The block the caret is in, for the fast paragraph pass. Falls back to the
 * first prose block so the button still does something when the author has not
 * placed the caret. Code blocks are returned so the server can exclude them.
 */
export function currentParagraphHtml(): string | null {
  const editor = document.querySelector<HTMLElement>(
    ".admin-rich-editor .ql-editor",
  );
  if (!editor) return null;

  const selection = window.getSelection();
  let block: Element | null = null;
  if (selection && selection.rangeCount > 0) {
    const anchor = selection.anchorNode;
    const element = anchor instanceof Element
      ? anchor
      : anchor?.parentElement ?? null;
    if (element && editor.contains(element)) {
      block = element.closest(BLOCK_SELECTOR);
    }
  }
  block ??= editor.querySelector(BLOCK_SELECTOR);
  if (!block) return null;
  return block.outerHTML;
}
