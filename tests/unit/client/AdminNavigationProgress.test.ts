import {afterEach, describe, expect, it, vi} from "vitest";
import {prepareAdminNavigation, withAdminNavigationProgress} from "@/client/AdminNavigationProgress";

function installIndicator() {
  const attributes = new Map<string, string>();
  const content = {
    setAttribute: attributes.set.bind(attributes),
    removeAttribute: attributes.delete.bind(attributes),
  };
  const status = {textContent: ""};
  const heading = {textContent: "Home"};
  vi.stubGlobal("document", Object.assign(new EventTarget(), {
    querySelectorAll: (selector: string) => selector === "[data-admin-page-title]" ? [heading] : [],
    getElementById: (id: string) => id === "admin-page-content" ? content : status,
  }));
  return {attributes, status, heading};
}

function navigation(signal = new AbortController().signal) {
  return {signal, to: new URL("https://example.com/admin/pages/"), defaultPrevented: false};
}

afterEach(() => vi.unstubAllGlobals());

describe("dashboard navigation progress", () => {
  it("commits an editor URL before loading it once and keeps the current islands until the response", async () => {
    const {heading} = installIndicator();
    const from = new URL("https://example.com/studio/items/list/");
    const to = new URL("https://example.com/studio/items/example/?tab=media");
    const load = vi.fn(async () => {});
    const navigate = vi.fn(async () => {});
    const preparation = (navigationType: "push" | "replace") => Object.assign(
      new Event("astro:before-preparation", {cancelable: true}),
      {
        from, to, navigationType, signal: new AbortController().signal, loader: load,
        direction: "forward", newDocument: document, sourceElement: undefined,
        info: undefined, formData: undefined,
      },
    );
    const push = preparation("push");
    prepareAdminNavigation(push, "studio", navigate);
    await push.loader();
    const replaceIslands = vi.fn();
    const swap = Object.assign(new Event("astro:before-swap"), {
      signal: push.signal, swap: replaceIslands,
    });
    document.dispatchEvent(swap);
    swap.swap();
    expect(replaceIslands).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    document.dispatchEvent(new Event("astro:after-swap"));
    expect(navigate).toHaveBeenCalledExactlyOnceWith(to.href, {history: "replace"});
    const replace = preparation("replace");
    prepareAdminNavigation(replace, "studio", navigate);
    await replace.loader();
    expect(heading.textContent).toBe("Edit item");
    expect(load).toHaveBeenCalledOnce();
    document.dispatchEvent(new Event("astro:before-swap"));
    document.dispatchEvent(new Event("astro:after-swap"));
    expect(navigate).toHaveBeenCalledOnce();
  });

  it("clears an aborted load without letting it hide a newer navigation", async () => {
    const {attributes, status, heading} = installIndicator();
    const first = new AbortController();
    let finishFirst!: () => void;
    const pending = withAdminNavigationProgress(navigation(first.signal), "Pages", () =>
      new Promise<void>((resolve) => { finishFirst = resolve; }));
    expect(attributes.get("aria-busy")).toBe("true");
    expect(heading.textContent).toBe("Pages");
    expect(status.textContent).toContain("Pages");
    first.abort();
    expect(heading.textContent).toBe("Home");
    expect(attributes.has("aria-busy")).toBe(false);
    expect(status.textContent).toBe("");

    await withAdminNavigationProgress(navigation(), "Pages", async () => {
      finishFirst();
      await pending;
      expect(attributes.get("aria-busy")).toBe("true");
    });
    expect(attributes.get("aria-busy")).toBe("true");
    document.dispatchEvent(new Event("astro:before-swap"));
    expect(attributes.has("aria-busy")).toBe(false);
    expect(status.textContent).toBe("");
  });

  it("resets the page after a failed load and propagates the error", async () => {
    const {attributes, status} = installIndicator();
    await expect(withAdminNavigationProgress(navigation(), "Pages", async () => {
      throw new Error("offline");
    })).rejects.toThrow("offline");
    expect(attributes.has("aria-busy")).toBe(false);
    expect(status.textContent).toBe("");
  });
});
