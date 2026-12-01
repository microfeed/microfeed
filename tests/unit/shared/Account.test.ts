import {describe, expect, it} from "vitest";

import {
  PASSKEY_NAME_MAX_LENGTH,
  validatePasskeyName,
} from "@/shared/Account";

describe("passkey name validation", () => {
  it("accepts a printable name with surrounding space", () => {
    expect(validatePasskeyName("  MacBook Touch ID  ")).toBeNull();
  });

  it("requires a name", () => {
    expect(validatePasskeyName("   ")).toBe(
      "Enter a name for this passkey.",
    );
  });

  it("counts characters rather than UTF-16 units", () => {
    const emoji = "🔐";
    expect(
      validatePasskeyName(emoji.repeat(PASSKEY_NAME_MAX_LENGTH)),
    ).toBeNull();
    expect(
      validatePasskeyName(emoji.repeat(PASSKEY_NAME_MAX_LENGTH + 1)),
    ).toContain(String(PASSKEY_NAME_MAX_LENGTH));
  });

  it("rejects control and format characters", () => {
    expect(validatePasskeyName("Laptop\u0000")).toContain("control");
    expect(validatePasskeyName("Laptop\u200b")).toContain("control");
  });
});
