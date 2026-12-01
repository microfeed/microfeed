import {readFile} from "node:fs/promises";
import {describe, expect, it} from "vitest";

const stylesheet = () => readFile(
  new URL("../../src/styles/admin.css", import.meta.url),
  "utf8",
);

interface CssRule {
  declarations: string;
  selectors: string[];
}

function reducedMotionRules(css: string): CssRule[] {
  const marker = "@media (prefers-reduced-motion: reduce)";
  const blocks: string[] = [];
  let index = css.indexOf(marker);

  while (index !== -1) {
    const open = css.indexOf("{", index);
    let depth = 0;
    let end = open;

    for (; end < css.length; end += 1) {
      if (css[end] === "{") depth += 1;
      if (css[end] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }

    blocks.push(css.slice(open + 1, end));
    index = css.indexOf(marker, end);
  }

  return [...blocks.join("\n").replaceAll(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(
    (match) => ({
      declarations: match[2] ?? "",
      selectors: (match[1] ?? "").split(",").map((selector) => selector.trim()),
    }),
  );
}

const ruleFor = (rules: CssRule[], selector: string) =>
  rules.find((rule) => rule.selectors.includes(selector));

describe("Admin reduced motion", () => {
  it("keeps colour and background transitions instead of overriding every duration", async () => {
    const rules = reducedMotionRules(await stylesheet());

    expect(rules.length).toBeGreaterThan(0);
    for (const {declarations} of rules) {
      expect(declarations).not.toMatch(
        /(?:^|[;{\s])(?:transition|transition-duration|animation-duration|animation-iteration-count):/u,
      );
    }
  });

  it("stops the spinner, the skeletons, and the theme preview border", async () => {
    const rules = reducedMotionRules(await stylesheet());

    expect(ruleFor(rules, ".animate-spin")?.declarations).toMatch(
      /animation:\s*none/u,
    );
    expect(ruleFor(rules, ".animate-pulse")?.declarations).toMatch(
      /animation:\s*none/u,
    );
    expect(ruleFor(rules, ".theme-preview-button")?.declarations).toMatch(
      /animation:\s*none/u,
    );
  });

  it("removes transform travel while leaving colour feedback animated", async () => {
    const rules = reducedMotionRules(await stylesheet());
    const transitionRule = ruleFor(rules, ".transition-all");
    const properties = transitionRule?.declarations.match(
      /transition-property:([^;]+);/u,
    )?.[1];

    expect(properties).toBeDefined();
    expect(properties).not.toContain("transform");
    for (const property of ["color", "background-color", "border-color"]) {
      expect(properties).toContain(property);
    }
    expect(ruleFor(rules, ".transition-transform")).toBe(transitionRule);
  });

  it("removes popup travel while leaving their fades in place", async () => {
    const rules = reducedMotionRules(await stylesheet());
    const declarations = ruleFor(rules, "[data-open]")?.declarations ?? "";
    const expected: Record<string, string> = {
      "--tw-enter-scale": "1",
      "--tw-enter-rotate": "0deg",
      "--tw-enter-translate-x": "0",
      "--tw-enter-translate-y": "0",
      "--tw-exit-scale": "1",
      "--tw-exit-rotate": "0deg",
      "--tw-exit-translate-x": "0",
      "--tw-exit-translate-y": "0",
    };

    for (const [property, value] of Object.entries(expected)) {
      expect(declarations).toMatch(new RegExp(`${property}:\\s*${value};`, "u"));
    }
    expect(declarations).not.toContain("--tw-enter-opacity");
    expect(declarations).not.toContain("--tw-exit-opacity");
  });
});
