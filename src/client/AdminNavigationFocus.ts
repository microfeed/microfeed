/**
 * Returns the admin page heading that is actually rendered at the current
 * viewport. The top bar carries one heading per breakpoint in the same
 * document, so the hidden variant must be skipped rather than focused.
 */
export function selectAdminPageHeading(root: ParentNode): HTMLElement | null {
  const headings = root.querySelectorAll<HTMLElement>(
    "[data-admin-page-heading]",
  );
  for (const heading of headings) {
    if (heading.getClientRects().length > 0) return heading;
  }
  return null;
}

/**
 * Moves focus to the page heading so assistive technology announces the new
 * page. `tabIndex = -1` keeps the heading programmatically focusable without
 * adding a tab stop, and `preventScroll` avoids fighting scroll restoration.
 */
export function focusAdminPageHeading(root: ParentNode): boolean {
  const heading = selectAdminPageHeading(root);
  if (!heading) return false;
  heading.tabIndex = -1;
  heading.focus({preventScroll: true});
  return true;
}

export interface AdminNavigationFocus {
  /** Arms focus only for navigations that replace the page. */
  onBeforeSwap(navigationType: "push" | "replace" | "traverse"): void;
  /** Focuses the new page heading, and only after a navigation. */
  onPageLoad(root: ParentNode): boolean;
}

/**
 * Tracks Astro client-side navigations so the handler leaves the first page
 * load, and the full-document load used by the login transition, alone.
 *
 * History traversal is also left alone: the browser restores the reader's
 * previous scroll position, and moving focus to the heading would send a
 * screen reader back to the top of the page instead.
 */
export function createAdminNavigationFocus(): AdminNavigationFocus {
  let navigationPending = false;
  return {
    onBeforeSwap(navigationType) {
      navigationPending = navigationType !== "traverse";
    },
    onPageLoad(root) {
      if (!navigationPending) return false;
      navigationPending = false;
      return focusAdminPageHeading(root);
    },
  };
}
