import {afterEach, describe, expect, it, vi} from "vitest";

import {focusChecklistField} from "@/client/ChecklistFocus";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checklist finding focus", () => {
  it("targets the field, opens its section, and focuses the control", () => {
    const focus = vi.fn();
    const details = {open: false};
    const target = {
      closest: vi.fn(() => details),
      matches: vi.fn(() => false),
      querySelector: vi.fn(() => ({focus})),
      scrollIntoView: vi.fn(),
    };
    const querySelector = vi.fn(() => target);
    vi.stubGlobal("document", {querySelector});

    expect(focusChecklistField("seo.description")).toBe(true);
    expect(querySelector).toHaveBeenCalledWith(
      '[data-checklist-field="seo.description"]',
    );
    expect(details.open).toBe(true);
    expect(target.scrollIntoView).toHaveBeenCalledWith({block: "center"});
    expect(focus).toHaveBeenCalledWith({preventScroll: true});
  });

  it("prefers the editable control over a help button inside the field", () => {
    const controlFocus = vi.fn();
    const buttonFocus = vi.fn();
    const target = {
      closest: vi.fn(() => null),
      matches: vi.fn(() => false),
      querySelector: vi.fn((selector: string) =>
        selector.includes("contenteditable")
          ? {focus: controlFocus}
          : {focus: buttonFocus}),
      scrollIntoView: vi.fn(),
    };
    vi.stubGlobal("document", {querySelector: vi.fn(() => target)});

    expect(focusChecklistField("description")).toBe(true);
    expect(controlFocus).toHaveBeenCalledWith({preventScroll: true});
    expect(buttonFocus).not.toHaveBeenCalled();
  });

  it("reports a missing field instead of throwing", () => {
    vi.stubGlobal("document", {querySelector: vi.fn(() => null)});
    expect(focusChecklistField("title")).toBe(false);
  });
});
