import {
  normalizeItemStatusFilter,
  type ItemStatusFilter,
} from "./ItemList";

/**
 * Column labels for the items table. The keys are the accessor and display ids
 * of the TanStack columns in the admin items list, so the stacked narrow
 * layout can name each cell the way its column header names it.
 */
export const ITEM_TABLE_COLUMN_LABELS = {
  actions: "Actions",
  createdAtMs: "Created at",
  mediaFile: "Media",
  pubDateMs: "Published at",
  title: "Item",
  updatedAtMs: "Updated at",
} as const;

export type ItemTableColumnId = keyof typeof ITEM_TABLE_COLUMN_LABELS;

/** Accessible name of the keyboard-focusable region that scrolls the table. */
export const ITEM_TABLE_SCROLL_LABEL = "Items table";

const STATUS_FILTER_LABELS: Record<ItemStatusFilter, string> = {
  all: "All items",
  published: "Published",
  unlisted: "Unlisted",
  unpublished: "Unpublished",
};

export function itemStatusFilterLabel(value: unknown): string {
  return STATUS_FILTER_LABELS[normalizeItemStatusFilter(value)];
}

/** Caption naming the table, which survives the stacked layout. */
export function itemsTableCaption(value: unknown): string {
  const statusFilter = normalizeItemStatusFilter(value);
  const label = STATUS_FILTER_LABELS[statusFilter];
  return statusFilter === "all" ? label : `${label} items`;
}

export function itemTableColumnLabel(columnId: string): string | undefined {
  return Object.hasOwn(ITEM_TABLE_COLUMN_LABELS, columnId)
    ? ITEM_TABLE_COLUMN_LABELS[columnId as ItemTableColumnId]
    : undefined;
}
