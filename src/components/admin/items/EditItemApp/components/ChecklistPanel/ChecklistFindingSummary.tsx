import {cn} from "@/lib/utils";
import type {ChecklistFinding} from "@/shared/PrePublishChecklist";

const SEVERITY_LABELS = {
  block: "Blocking",
  warn: "Advisory",
} as const;

/**
 * One finding's severity and message, shared by the live panel and the
 * override dialog so the two surfaces cannot describe a finding differently.
 */
export default function ChecklistFindingSummary({
  finding,
}: {
  finding: ChecklistFinding;
}) {
  return (
    <>
      <span
        className={cn(
          "text-[11px] font-semibold tracking-wide uppercase",
          finding.severity === "block"
            ? "text-destructive"
            : "text-muted-foreground",
        )}
      >
        {SEVERITY_LABELS[finding.severity]}
      </span>
      <span className="mt-0.5 block text-sm leading-5">
        {finding.message}
      </span>
    </>
  );
}
