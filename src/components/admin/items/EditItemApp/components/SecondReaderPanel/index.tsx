import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {useAiTaskAvailability} from "@/client/AiAvailability";
import {
  SECOND_READER_KIND_DESCRIPTIONS,
  SECOND_READER_KIND_LABELS,
  secondReaderQuestionFingerprint,
  type SecondReaderQuestion,
  type SecondReaderQuestionKind,
} from "@/shared/SecondReader";

interface Props {
  /** A pass has returned for the draft on screen, even if it raised nothing. */
  asked: boolean;
  asking: boolean;
  /** Questions withheld because the author dismissed them for this draft. */
  suppressed: number;
  error?: string;
  note?: string;
  questions: SecondReaderQuestion[];
  /** The draft has changed since these questions were asked. */
  stale: boolean;
  onAsk: () => void;
  onDismiss: (question: SecondReaderQuestion) => void;
  onSelect: (question: SecondReaderQuestion) => void;
}

const KIND_CLASSES: Record<SecondReaderQuestionKind, string> = {
  repetition: "bg-muted text-muted-foreground",
  "structural-gap": "bg-secondary text-secondary-foreground",
  "undefined-term": "bg-accent text-accent-foreground",
  "unsupported-claim": "bg-primary/10 text-primary",
};

/**
 * The second reader asks about a draft and never rewrites it. Every question
 * names its kind and its paragraph; selecting one moves the editor there, and
 * dismissing one hides it for that exact draft. A question that has outlived
 * the text is labelled stale rather than silently removed.
 */
export default function SecondReaderPanel({
  asked,
  asking,
  suppressed,
  error,
  note,
  questions,
  stale,
  onAsk,
  onDismiss,
  onSelect,
}: Props) {
  const availability = useAiTaskAvailability("secondReader");
  const unavailableReason = availability?.status === "ready"
    ? null
    : availability?.reason;
  return (
    <section
      aria-labelledby="item-second-reader-heading"
      className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold" id="item-second-reader-heading">
          Second reader
        </h2>
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {asking
            ? "Reading…"
            : questions.length > 0
              ? `${questions.length} ${questions.length === 1 ? "question" : "questions"}`
              : asked
                ? suppressed > 0
                  ? `${suppressed} dismissed`
                  : "Nothing raised"
                : "Not asked yet"}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {unavailableReason ??
          "Reads this draft and asks questions about it. It never rewrites your text."}
      </p>
      <div className="mt-3">
        <Button
          disabled={asking || Boolean(unavailableReason)}
          onClick={onAsk}
          size="sm"
          title={unavailableReason ?? undefined}
          type="button"
          variant="outline"
        >
          {asking ? "Reading…" : asked ? "Ask again" : "Ask for questions"}
        </Button>
      </div>
      {error && (
        <p className="mt-3 text-xs text-destructive" role="alert">{error}</p>
      )}
      {note && (
        <p className="mt-3 text-xs text-muted-foreground">{note}</p>
      )}
      {stale && (
        <p
          className="mt-3 rounded-[10px] border border-dashed p-2 text-xs text-muted-foreground"
          role="status"
        >
          The draft has changed since these questions were asked. Ask again to
          read the current version.
        </p>
      )}
      {questions.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {asked
            ? suppressed > 0
              ? `${suppressed} ${suppressed === 1 ? "question" : "questions"} dismissed for this draft.`
              : "Nothing worth raising. The draft holds up as it is."
            : "No questions yet. Ask when you want a second read."}
        </p>
      ) : (
        <ul className="mt-3 grid max-h-[32rem] gap-2 overflow-y-auto pr-1">
          {questions.map((question) => (
            <li
              className="rounded-[10px] border bg-background p-3"
              key={secondReaderQuestionFingerprint(question)}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide uppercase",
                    KIND_CLASSES[question.kind],
                  )}
                >
                  {SECOND_READER_KIND_LABELS[question.kind]}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="text-[0.65rem] font-medium text-muted-foreground">
                    Paragraph {question.paragraph}
                  </span>
                  {stale && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide text-muted-foreground uppercase">
                      Stale
                    </span>
                  )}
                </div>
              </div>
              <button
                aria-label={`Go to paragraph ${question.paragraph}: ${question.question}`}
                className="mt-2 block w-full text-left text-sm font-medium hover:underline"
                onClick={() => onSelect(question)}
                title={`Go to paragraph ${question.paragraph}`}
                type="button"
              >
                {question.question}
              </button>
              <p className="mt-1 text-xs text-muted-foreground">
                {SECOND_READER_KIND_DESCRIPTIONS[question.kind]}
              </p>
              <div className="mt-2 flex justify-end">
                <Button
                  onClick={() => onDismiss(question)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Dismiss
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
