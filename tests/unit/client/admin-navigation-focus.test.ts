import {describe, expect, it, vi} from "vitest";

import {
  createAdminNavigationFocus,
  focusAdminPageHeading,
  selectAdminPageHeading,
} from "@/client/AdminNavigationFocus";

interface HeadingStub {
  focus: ReturnType<typeof vi.fn>;
  getClientRects: () => unknown[];
  tabIndex: number;
}

/** The admin top bar renders one heading per breakpoint, both in the DOM. */
function heading({rendered}: {rendered: boolean}): HeadingStub {
  return {
    focus: vi.fn(),
    getClientRects: () => (rendered ? [{}] : []),
    tabIndex: 0,
  };
}

/**
 * Matches headings only through the hook the top bar markup provides, so a
 * changed selector fails here instead of silently finding nothing in the app.
 */
function headingRoot(...headings: HeadingStub[]): ParentNode {
  return {
    querySelectorAll: (selector: string) =>
      selector === "[data-admin-page-heading]" ? headings : [],
  } as unknown as ParentNode;
}

function asElement(stub: HeadingStub): HTMLElement {
  return stub as unknown as HTMLElement;
}

describe("admin page heading selection", () => {
  it("selects the first heading that is rendered at this viewport", () => {
    const hidden = heading({rendered: false});
    const visible = heading({rendered: true});

    expect(selectAdminPageHeading(headingRoot(hidden, visible)))
      .toBe(asElement(visible));
  });

  it("does not select a heading that is hidden by a breakpoint", () => {
    const hidden = heading({rendered: false});

    expect(selectAdminPageHeading(headingRoot(hidden))).toBeNull();
  });
});

describe("admin page heading focus", () => {
  it("makes the heading a programmatic target and focuses it without scrolling", () => {
    const visible = heading({rendered: true});

    expect(focusAdminPageHeading(headingRoot(visible))).toBe(true);
    expect(visible.tabIndex).toBe(-1);
    expect(visible.focus).toHaveBeenCalledWith({preventScroll: true});
  });

  it("reports when no heading is available to receive focus", () => {
    const hidden = heading({rendered: false});

    expect(focusAdminPageHeading(headingRoot(hidden))).toBe(false);
    expect(hidden.focus).not.toHaveBeenCalled();
  });
});

describe("admin navigation focus lifecycle", () => {
  it("leaves the first page load alone", () => {
    const visible = heading({rendered: true});
    const focus = createAdminNavigationFocus();

    expect(focus.onPageLoad(headingRoot(visible))).toBe(false);
    expect(visible.focus).not.toHaveBeenCalled();
  });

  it("focuses the heading once a client-side navigation has landed", () => {
    const visible = heading({rendered: true});
    const focus = createAdminNavigationFocus();

    focus.onBeforeSwap("push");
    expect(focus.onPageLoad(headingRoot(visible))).toBe(true);
    expect(visible.focus).toHaveBeenCalledTimes(1);
  });

  it("does not focus twice for a single navigation", () => {
    const visible = heading({rendered: true});
    const focus = createAdminNavigationFocus();

    focus.onBeforeSwap("push");
    focus.onPageLoad(headingRoot(visible));
    expect(focus.onPageLoad(headingRoot(visible))).toBe(false);
    expect(visible.focus).toHaveBeenCalledTimes(1);
  });

  it("leaves browser back/forward focus where the reader left it", () => {
    const visible = heading({rendered: true});
    const focus = createAdminNavigationFocus();

    focus.onBeforeSwap("traverse");
    expect(focus.onPageLoad(headingRoot(visible))).toBe(false);
    expect(visible.focus).not.toHaveBeenCalled();
  });

  it("does not carry a pending focus across a history traversal", () => {
    const visible = heading({rendered: true});
    const focus = createAdminNavigationFocus();

    focus.onBeforeSwap("push");
    focus.onBeforeSwap("traverse");
    expect(focus.onPageLoad(headingRoot(visible))).toBe(false);
    expect(visible.focus).not.toHaveBeenCalled();
  });
});
