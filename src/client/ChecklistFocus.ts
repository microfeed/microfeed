import type {ChecklistField} from "@/shared/PrePublishChecklist";

const PREFERRED =
  'input:not([type="hidden"]), textarea, select, [contenteditable="true"]';
const FOCUSABLE = `${PREFERRED}, a[href], button`;

/**
 * Moves the author from a checklist finding to the field it concerns. The
 * editor marks each target with `data-checklist-field`; nested targets open
 * their collapsed section first so the field is usable when it receives focus.
 */
export function focusChecklistField(field: ChecklistField): boolean {
  const target = document.querySelector<HTMLElement>(
    `[data-checklist-field="${field}"]`,
  );
  if (!target) return false;

  const section = target.closest("details");
  if (section && !section.open) section.open = true;

  target.scrollIntoView({block: "center"});
  const focusable = target.matches(FOCUSABLE)
    ? target
    : target.querySelector<HTMLElement>(PREFERRED) ??
      target.querySelector<HTMLElement>(FOCUSABLE);
  if (!focusable) return false;
  focusable.focus({preventScroll: true});
  return true;
}
