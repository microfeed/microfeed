import {focusChecklistField} from "@/client/ChecklistFocus";
import {cn} from "@/lib/utils";
import {
  blockingFindings,
  type ChecklistFinding,
  type ChecklistOverrideRecord,
} from "@/shared/PrePublishChecklist";

import ChecklistFindingSummary from "./ChecklistFindingSummary";

interface Props {
  findings: ChecklistFinding[];
  overrides?: ChecklistOverrideRecord[];
}

/**
 * The checklist surface. It is derived from item state on every render, so
 * the author sees a finding as soon as the text that causes it changes.
 * Selecting a finding jumps to the field it concerns.
 */
export default function ChecklistPanel({findings, overrides = []}: Props) {
  const blocking = blockingFindings(findings).length;
  const advisory = findings.length - blocking;

  return (
    <section
      aria-labelledby="item-checklist-heading"
      className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold" id="item-checklist-heading">
          Pre-publish checklist
        </h2>
        <p className="text-xs text-muted-foreground">
          {findings.length === 0
            ? "Ready"
            : `${blocking} blocking · ${advisory} advisory`}
        </p>
      </div>
      {findings.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No issues found. This item is ready to publish.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Select a finding to go to its field.
          </p>
          <ul className="mt-3 grid max-h-80 gap-2 overflow-y-auto pr-1">
            {findings.map((finding) => (
              <li key={`${finding.rule}-${finding.field}`}>
                <button
                  className={cn(
                    "w-full rounded-[10px] border px-3 py-2 text-left transition",
                    finding.severity === "block"
                      ? "border-destructive/30 bg-destructive/5 hover:border-destructive/60"
                      : "border-border bg-background hover:border-primary/40 hover:bg-accent/30",
                  )}
                  onClick={() => focusChecklistField(finding.field)}
                  type="button"
                >
                  <ChecklistFindingSummary finding={finding} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {overrides.length > 0 && (
        <details className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            Override history ({overrides.length})
          </summary>
          <ul className="mt-2 grid gap-3">
            {overrides.map((override, index) => (
              <li key={`${override.createdAtMs}-${index}`}>
                <p className="text-xs font-medium">
                  {new Date(override.createdAtMs).toLocaleString()}
                </p>
                <ul className="mt-1 grid gap-1">
                  {override.findings.map((finding) => (
                    <li key={`${finding.rule}-${finding.field}`}>
                      <ChecklistFindingSummary finding={finding} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
