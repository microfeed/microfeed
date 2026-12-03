import {cn} from "@/lib/utils";
import {Button} from "@/components/ui/button";
import {useAiTaskAvailability} from "@/client/AiAvailability";
import {focusChecklistField} from "@/client/ChecklistFocus";
import {
  PROOFREADING_CATEGORY_LABELS,
  type ProofreadingProposal,
} from "@/shared/Proofreading";
import type {AiSpellingVariant} from "@/shared/AiSettings";
import {AI_SPELLING_VARIANT_LABELS} from "@/shared/AiSettings";

export interface ProofreadingSuggestion {
  canApply: boolean;
  dictionaryWord?: string;
  manualReason?: string;
  proposal: ProofreadingProposal;
}

interface Props {
  checking: boolean;
  error?: string;
  note?: string;
  proposals: ProofreadingSuggestion[];
  spellingReady: boolean;
  unresolvedWords: string[];
  variant: AiSpellingVariant;
  onAccept: (suggestion: ProofreadingSuggestion) => void;
  onAddWord: (word: string) => void;
  onCheck: (scope: "document" | "paragraph") => void;
  onReject: (suggestion: ProofreadingSuggestion) => void;
}

const CATEGORY_CLASSES: Record<string, string> = {
  grammar: "bg-primary/10 text-primary",
  spelling: "bg-accent text-accent-foreground",
  typo: "bg-accent text-accent-foreground",
  usage: "bg-muted text-muted-foreground",
};

/**
 * One surface for every mechanical suggestion. Local spelling arrives without
 * a request; grammar and usage arrive when the author asks for a pass. Nothing
 * is applied until a specific suggestion is accepted, and a suggestion that
 * cannot be applied verbatim is labelled as a manual fix.
 */
export default function ProofreadingPanel({
  checking,
  error,
  note,
  proposals,
  spellingReady,
  unresolvedWords,
  variant,
  onAccept,
  onAddWord,
  onCheck,
  onReject,
}: Props) {
  const grammarAvailability = useAiTaskAvailability("proofreading");
  const grammarUnavailableReason = grammarAvailability?.status === "ready"
    ? null
    : grammarAvailability?.reason;
  return (
    <section
      aria-labelledby="item-proofreading-heading"
      className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold" id="item-proofreading-heading">
          Proofreading
        </h2>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {proposals.length + unresolvedWords.length === 0
            ? spellingReady ? "No suggestions" : "Checking spelling…"
            : `${proposals.length + unresolvedWords.length} remaining`}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Spelling is checked in this browser against the {AI_SPELLING_VARIANT_LABELS[variant]} dictionary.{" "}
        {grammarUnavailableReason ?? "Grammar and usage use your AI assistant."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={checking || Boolean(grammarUnavailableReason)}
          onClick={() => onCheck("paragraph")}
          size="sm"
          title={grammarUnavailableReason ?? undefined}
          type="button"
          variant="outline"
        >
          {checking ? "Checking…" : "Check paragraph"}
        </Button>
        <Button
          disabled={checking || Boolean(grammarUnavailableReason)}
          onClick={() => onCheck("document")}
          size="sm"
          title={grammarUnavailableReason ?? undefined}
          type="button"
          variant="outline"
        >
          Check document
        </Button>
      </div>
      {error && (
        <p className="mt-3 text-xs text-destructive" role="alert">{error}</p>
      )}
      {note && (
        <p className="mt-3 text-xs text-muted-foreground">{note}</p>
      )}
      {proposals.length === 0 && unresolvedWords.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing to fix. Keep writing; misspellings are underlined as you type.
        </p>
      ) : (
        <ul className="mt-3 grid max-h-[32rem] gap-2 overflow-y-auto pr-1">
          {proposals.map((suggestion) => {
            const {proposal} = suggestion;
            return (
              <li
                className="rounded-[10px] border bg-background p-3"
                key={`${proposal.category}-${proposal.original}-${proposal.replacement}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide uppercase",
                      CATEGORY_CLASSES[proposal.category],
                    )}
                  >
                    {PROOFREADING_CATEGORY_LABELS[proposal.category]}
                  </span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {suggestion.canApply ? (
                      <Button
                        onClick={() => onAccept(suggestion)}
                        size="sm"
                        type="button"
                      >
                        Accept
                      </Button>
                    ) : (
                      <Button
                        onClick={() => focusChecklistField("description")}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Fix in editor
                      </Button>
                    )}
                    <Button
                      onClick={() => onReject(suggestion)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Reject
                    </Button>
                  </div>
                </div>
                <p className="mt-2 break-words text-sm">
                  <span className="text-muted-foreground line-through decoration-destructive/60">
                    {proposal.original}
                  </span>
                  {" → "}
                  <span className="font-medium">{proposal.replacement}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {proposal.reason}
                </p>
                {!suggestion.canApply && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {suggestion.manualReason ??
                      "This change spans formatting, so it has to be fixed by hand."}
                  </p>
                )}
                {suggestion.dictionaryWord && (
                  <Button
                    className="mt-2"
                    onClick={() => onAddWord(suggestion.dictionaryWord!)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Add “{suggestion.dictionaryWord}” to dictionary
                  </Button>
                )}
              </li>
            );
          })}
          {unresolvedWords.length > 0 && (
            <li className="rounded-[10px] border border-dashed p-3">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Words with no suggestion
              </p>
              <ul className="mt-2 grid gap-2">
                {unresolvedWords.map((word) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2"
                    key={word.toLocaleLowerCase()}
                  >
                    <span className="text-sm">{word}</span>
                    <Button
                      onClick={() => onAddWord(word)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Add to dictionary
                    </Button>
                  </li>
                ))}
              </ul>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
