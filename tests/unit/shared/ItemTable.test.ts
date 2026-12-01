import {describe, expect, it} from "vitest";

import {ITEM_STATUS_FILTERS} from "@/shared/ItemList";
import {
  itemStatusFilterLabel,
  itemsTableCaption,
  itemTableColumnLabel,
} from "@/shared/ItemTable";

/** The accessor and display ids the admin items table renders as columns. */
const TABLE_COLUMN_IDS = [
  "title",
  "pubDateMs",
  "createdAtMs",
  "updatedAtMs",
  "mediaFile",
  "actions",
];

describe("item status filter labelling", () => {
  it("names the filter for the navigation and the table caption", () => {
    expect(itemStatusFilterLabel("published")).toBe("Published");
    expect(itemsTableCaption("published")).toBe("Published items");
    expect(itemStatusFilterLabel("all")).toBe("All items");
    expect(itemsTableCaption("all")).toBe("All items");
  });

  it("falls back to every item when the filter is missing or unknown", () => {
    expect(itemStatusFilterLabel("archived")).toBe("All items");
    expect(itemsTableCaption(undefined)).toBe("All items");
    expect(itemsTableCaption("  ")).toBe("All items");
  });

  it("captions every filter distinctly", () => {
    const captions = ITEM_STATUS_FILTERS.map(itemsTableCaption);

    expect(new Set(captions).size).toBe(ITEM_STATUS_FILTERS.length);
  });
});

describe("items table column labelling", () => {
  it("labels every rendered column exactly once", () => {
    const labels = TABLE_COLUMN_IDS.map(itemTableColumnLabel);

    expect(labels).toEqual([
      "Item",
      "Published at",
      "Created at",
      "Updated at",
      "Media",
      "Actions",
    ]);
    expect(new Set(labels).size).toBe(TABLE_COLUMN_IDS.length);
  });

  it("does not invent a label for a column it does not know", () => {
    expect(itemTableColumnLabel("toString")).toBeUndefined();
    expect(itemTableColumnLabel("")).toBeUndefined();
  });
});
