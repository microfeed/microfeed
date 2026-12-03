import {cn} from "@/lib/utils";
import {HOUSE_STYLE_CONVENTION_LABELS} from "@/shared/HouseStyle";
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
          "text-xs font-semibold tracking-wide uppercase",
          finding.severity === "block"
            ? "text-destructive"
            : "text-muted-foreground",
        )}
      >
        {SEVERITY_LABELS[finding.severity]}
      </span>
      {finding.convention && (
        <span className="ml-2 text-xs font-semibold tracking-wide text-primary uppercase">
          House style · {HOUSE_STYLE_CONVENTION_LABELS[finding.convention]}
        </span>
      )}
      <span className="mt-0.5 block text-sm leading-5">
        {finding.message}
      </span>
    </>
  );
}
