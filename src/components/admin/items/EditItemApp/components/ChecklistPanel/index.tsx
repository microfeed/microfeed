import {focusChecklistField} from "@/client/ChecklistFocus";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
  HOUSE_STYLE_CONVENTION_LABELS,
  HOUSE_STYLE_CONVENTIONS,
  type HouseStyleConvention,
} from "@/shared/HouseStyle";
import {
  blockingFindings,
  type ChecklistFinding,
  type ChecklistOverrideRecord,
} from "@/shared/PrePublishChecklist";

import ChecklistFindingSummary from "./ChecklistFindingSummary";

interface Props {
  findings: ChecklistFinding[];
  onAllowException?: (finding: ChecklistFinding) => void;
  onFixStyle?: (findings: ChecklistFinding[]) => void;
  overrides?: ChecklistOverrideRecord[];
}

function styleGroups(
  findings: readonly ChecklistFinding[],
): Array<{convention: HouseStyleConvention; findings: ChecklistFinding[]}> {
  return HOUSE_STYLE_CONVENTIONS
    .map((convention) => ({
      convention,
      findings: findings.filter((finding) => finding.convention === convention),
    }))
    .filter((group) => group.findings.length > 0);
}

/**
 * The checklist surface. It is derived from item state on every render, so the
 * author sees a finding as soon as the text that causes it changes. Selecting
 * a checklist finding jumps to the field it concerns.
 *
 * House-style findings stay in their own group: they are the author's
 * conventions rather than mechanical errors, so they must not read like the
 * grammar suggestions in the proofreading panel. They are also the only
 * findings that offer a one-click fix for every mechanical occurrence and a
 * per-occurrence exception.
 */
export default function ChecklistPanel({
  findings,
  onAllowException,
  onFixStyle,
  overrides = [],
}: Props) {
  const blocking = blockingFindings(findings).length;
  const advisory = findings.length - blocking;
  const style = styleGroups(findings.filter((finding) => finding.convention));
  const checklist = findings.filter((finding) => !finding.convention);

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
          {checklist.length > 0 && (
            <>
              <p className="mt-1 text-xs text-muted-foreground">
                Select a finding to go to its field.
              </p>
              <ul className="mt-3 grid max-h-80 gap-2 overflow-y-auto pr-1">
                {checklist.map((finding, index) => (
                  <li key={`${finding.rule}-${finding.field}-${index}`}>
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
          {style.length > 0 && (
            <div className="mt-3 rounded-[10px] border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-primary uppercase">
                  House style
                </h3>
                <p className="text-xs text-muted-foreground">
                  {style.reduce((total, group) => total + group.findings.length, 0)}{" "}
                  {style.reduce((total, group) => total + group.findings.length, 0) === 1
                    ? "occurrence"
                    : "occurrences"}
                </p>
              </div>
              <ul className="mt-2 grid gap-3">
                {style.map((group) => {
                  const fixable = group.findings.filter((finding) => finding.fix);
                  return (
                    <li key={group.convention}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium">
                          {HOUSE_STYLE_CONVENTION_LABELS[group.convention]}
                        </p>
                        {onFixStyle && fixable.length > 0 && (
                          <Button
                            onClick={() => onFixStyle(group.findings)}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            Fix all ({fixable.length})
                          </Button>
                        )}
                      </div>
                      <ul className="mt-1 grid gap-1">
                        {group.findings.map((finding, index) => (
                          <li
                            className="flex flex-wrap items-start justify-between gap-2 rounded-[8px] bg-background/70 px-2 py-1.5"
                            key={`${group.convention}-${index}`}
                          >
                            <p className="text-sm leading-5">{finding.message}</p>
                            {onAllowException && finding.exceptionKey && (
                              <Button
                                onClick={() => onAllowException(finding)}
                                size="sm"
                                type="button"
                                variant="ghost"
                              >
                                Allow exception
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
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
                  {override.findings.map((finding, findingIndex) => (
                    <li key={`${finding.rule}-${finding.field}-${findingIndex}`}>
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
