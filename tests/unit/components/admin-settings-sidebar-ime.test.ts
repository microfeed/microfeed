import React from "react";
import {afterEach, describe, expect, it, vi} from "vitest";

import AdminSettingsSidebar from "@/components/admin/settings/AdminSettingsSidebar";

// Exercise the search key handler without a DOM test framework. Hook state is
// mocked so the component can be called directly and its element props read.
const hooks = vi.hoisted(() => ({
  cursor: 0,
  values: [] as unknown[],
  effects: [] as Array<() => void | (() => void)>,
}));

vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useState(initial: unknown) {
      const index = hooks.cursor++;
      if (!(index in hooks.values)) hooks.values[index] = initial;
      return [hooks.values[index], () => {}];
    },
    useMemo(factory: () => unknown) {
      return factory();
    },
    useEffect(effect: () => void | (() => void)) {
      hooks.effects.push(effect);
    },
  };
});

const DATA = {
  backUrl: "/admin/",
  deployment: {deployedAt: "2026-08-04T12:00:00.000Z", protected: true},
  sectionsUrl: "/admin/settings/",
};

interface SearchHandlers {
  children?: React.ReactNode;
  onKeyDown?: (event: {
    key: string;
    nativeEvent: {isComposing: boolean; keyCode: number};
    preventDefault: () => void;
  }) => void;
}

function searchHandlers(): SearchHandlers {
  const tree = AdminSettingsSidebar({data: DATA, onNavigate: vi.fn()});
  const find = (node: React.ReactNode): SearchHandlers | null => {
    if (!React.isValidElement<SearchHandlers>(node)) return null;
    if (typeof node.props.onKeyDown === "function") return node.props;
    for (const child of React.Children.toArray(node.props.children)) {
      const found = find(child);
      if (found) return found;
    }
    return null;
  };
  const found = find(tree);
  if (!found) throw new Error("The settings search input was not rendered.");
  return found;
}

function keyEvent(key: string, isComposing: boolean, keyCode = 13) {
  return {key, nativeEvent: {isComposing, keyCode}, preventDefault: vi.fn()};
}

afterEach(() => {
  hooks.values = [];
  hooks.effects = [];
  hooks.cursor = 0;
  vi.unstubAllGlobals();
});

describe("admin settings search IME handling", () => {
  it("leaves Enter to the IME instead of opening the first matching section", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {location: {assign, hash: ""}});
    vi.stubGlobal("document", {getElementById: () => null});

    const composing = keyEvent("Enter", true);
    searchHandlers().onKeyDown!(composing);
    expect(composing.preventDefault).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();

    const processKey = keyEvent("Enter", false, 229);
    searchHandlers().onKeyDown!(processKey);
    expect(processKey.preventDefault).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("still opens the first matching section for a plain Enter", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", {location: {assign, hash: ""}});
    vi.stubGlobal("document", {getElementById: () => null});

    const plain = keyEvent("Enter", false);
    searchHandlers().onKeyDown!(plain);

    expect(plain.preventDefault).toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith("/admin/settings/#custom-code");
  });
});
