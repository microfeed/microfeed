import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe, expect, it, vi} from "vitest";

import ChecklistPanel from "@/components/admin/items/EditItemApp/components/ChecklistPanel";
import ChecklistFindingSummary from "@/components/admin/items/EditItemApp/components/ChecklistPanel/ChecklistFindingSummary";
import HouseStyleSettingsApp from "@/components/admin/settings/HouseStyleSettingsApp";
import type {ChecklistFinding} from "@/shared/PrePublishChecklist";

const STRUCTURE_FINDING: ChecklistFinding = {
  field: "categories",
  message: "Choose at least one category.",
  rule: "missing-category",
  severity: "block",
};

const STYLE_FINDING: ChecklistFinding = {
  convention: "quoteStyle",
  exceptionKey: {context: "before\u0000after", original: '"quote"'},
  field: "description",
  fix: {original: '"quote"', replacement: "“quote”"},
  message: "Use curly quotes instead of straight ones.",
  rule: "quote-style",
  severity: "warn",
};

const MANUAL_STYLE_FINDING: ChecklistFinding = {
  convention: "serialComma",
  exceptionKey: {context: "before\u0000after", original: "a, b and c"},
  field: "description",
  message: "Use a serial comma before “and”.",
  rule: "serial-comma",
  severity: "warn",
};

describe("house style in the item editor", () => {
  it("keeps style findings in a distinct group with their convention named", () => {
    const output = renderToStaticMarkup(React.createElement(ChecklistPanel, {
      findings: [STRUCTURE_FINDING, STYLE_FINDING],
      onAllowException: vi.fn(),
      onFixStyle: vi.fn(),
    }));

    expect(output).toContain("Pre-publish checklist");
    expect(output).toContain("House style");
    expect(output).toContain("Quote style");
    expect(output).toContain("Use curly quotes instead of straight ones.");
    expect(output).toContain("Fix all (1)");
    expect(output).toContain("Allow exception");
    expect(output.indexOf("Choose at least one category."))
      .toBeLessThan(output.indexOf("House style"));
  });

  it("does not offer a fix for a convention that needs judgement", () => {
    const output = renderToStaticMarkup(React.createElement(ChecklistPanel, {
      findings: [MANUAL_STYLE_FINDING],
      onAllowException: vi.fn(),
      onFixStyle: vi.fn(),
    }));
    expect(output).toContain("Serial comma");
    expect(output).not.toContain("Fix all");
    expect(output).toContain("Allow exception");
  });

  it("labels a style finding with its convention in the shared summary", () => {
    const output = renderToStaticMarkup(
      React.createElement(ChecklistFindingSummary, {finding: STYLE_FINDING}),
    );
    expect(output).toContain("House style · Quote style");
    expect(output).toContain("Advisory");
  });
});

describe("house style settings", () => {
  it("renders every convention and leaves optional ones unset", () => {
    const output = renderToStaticMarkup(
      React.createElement(HouseStyleSettingsApp),
    );
    for (const label of [
      "Spelling variant",
      "Quote style",
      "Dash style",
      "Serial comma",
      "Number style",
      "Heading capitalization",
      "Date format",
    ]) {
      expect(output).toContain(label);
    }
    expect(output).toContain("Not set");
    expect(output).toContain("Curly");
  });
});
