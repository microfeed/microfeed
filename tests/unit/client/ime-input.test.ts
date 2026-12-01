import {describe, expect, it} from "vitest";

import {isImeCompositionKey, shouldIgnoreEnter} from "@/client/ImeInput";

describe("IME input guard", () => {
  it("treats Enter that confirms a composing candidate as an IME key", () => {
    expect(
      shouldIgnoreEnter({
        key: "Enter",
        nativeEvent: {isComposing: true, keyCode: 13},
      }),
    ).toBe(true);
  });

  it("treats the IME process key as composition even without isComposing", () => {
    expect(
      shouldIgnoreEnter({
        key: "Enter",
        nativeEvent: {isComposing: false, keyCode: 229},
      }),
    ).toBe(true);
    expect(shouldIgnoreEnter({key: "Process", keyCode: 229})).toBe(true);
    expect(isImeCompositionKey({key: "Process", keyCode: 229})).toBe(true);
    expect(
      isImeCompositionKey({key: "Process", nativeEvent: {keyCode: 229}}),
    ).toBe(true);
  });

  it("reads composition state from either the synthetic or native event", () => {
    expect(isImeCompositionKey({key: "a", isComposing: true})).toBe(true);
    expect(isImeCompositionKey({key: "a", nativeEvent: {isComposing: true}}))
      .toBe(true);
  });

  it("leaves a plain Enter and unrelated keys alone", () => {
    expect(
      shouldIgnoreEnter({key: "Enter", nativeEvent: {isComposing: false}}),
    ).toBe(false);
    expect(shouldIgnoreEnter({key: "Enter", keyCode: 13})).toBe(false);
    expect(shouldIgnoreEnter({key: "ArrowDown", isComposing: true})).toBe(
      false,
    );
  });
});
