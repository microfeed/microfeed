import Requests from "@/client/requests";
import {ADMIN_URLS} from "@/shared/StringUtils";
import {
  secondReaderQuestionFingerprint,
  type SecondReaderQuestion,
} from "@/shared/SecondReader";

import {focusSecondReaderParagraph} from "./SecondReaderFocus";

export interface SecondReaderState {
  /** A pass has returned for the draft on screen, even if it raised nothing. */
  asked: boolean;
  asking: boolean;
  /** Digest of the draft the questions were asked about. */
  draftHash?: string;
  error?: string;
  /** The exact HTML that produced the current questions, for staleness. */
  html?: string;
  note?: string;
  questions: SecondReaderQuestion[];
  /** Questions withheld because the author dismissed them for this draft. */
  suppressed: number;
}

export const EMPTY_SECOND_READER_STATE: SecondReaderState = {
  asked: false,
  asking: false,
  questions: [],
  suppressed: 0,
};

interface Options {
  getItemId: () => string;
  onChange: (state: SecondReaderState) => void;
  showError: (message: string) => void;
}

/**
 * The editor's second-reader session: one request state, one question list,
 * and the focus action. Keeping it outside the item component means the
 * panel's transitions are atomic and a failed re-ask leaves the previous read
 * intact instead of erasing it field by field.
 */
export default class SecondReaderController {
  private readonly dismissedHere = new Set<string>();
  private disposed = false;
  private requestVersion = 0;
  private state: SecondReaderState = {...EMPTY_SECOND_READER_STATE};
  private readonly options: Options;

  constructor(options: Options) {
    this.options = options;
  }

  private update(patch: Partial<SecondReaderState>): void {
    this.state = {...this.state, ...patch};
    if (!this.disposed) this.options.onChange(this.state);
  }

  async ask(html: string): Promise<void> {
    if (!html.trim()) {
      this.update({error: "Add some text first."});
      return;
    }
    const version = ++this.requestVersion;
    // The last completed read stays visible while the new one is in flight, so
    // a failed request never destroys answers that were valid a moment ago.
    this.update({asking: true, error: undefined, note: undefined});
    try {
      const response = await Requests.axiosPost(
        ADMIN_URLS.ajaxAiSecondReader(),
        {html, itemId: this.options.getItemId()},
        {timeout: 45_000},
      );
      if (this.disposed || version !== this.requestVersion) return;
      const answered = Array.isArray(response?.data?.questions)
        ? response.data.questions as SecondReaderQuestion[]
        : [];
      // A dismissal made while this request was in flight must not be undone
      // by the answer that arrives after it.
      const questions = answered.filter(
        (question) => !this.dismissedHere.has(
          secondReaderQuestionFingerprint(question),
        ),
      );
      const serverSuppressed = typeof response?.data?.suppressed === "number" &&
          response.data.suppressed >= 0
        ? response.data.suppressed
        : 0;
      this.update({
        asked: true,
        asking: false,
        draftHash: typeof response?.data?.draftHash === "string"
          ? response.data.draftHash
          : undefined,
        html,
        note: response?.data?.truncated
          ? "Read the first part of this draft. Split a very long post into sections to cover the end."
          : undefined,
        questions,
        suppressed: serverSuppressed + (answered.length - questions.length),
      });
    } catch (error: any) {
      if (this.disposed || version !== this.requestVersion) return;
      this.update({
        asking: false,
        error: error?.response?.data?.error ??
          "Couldn’t ask the second reader. Try again.",
      });
    }
  }

  /**
   * A dismissal is scoped to the draft that produced the question, so editing
   * the item brings the observation back. The row disappears at once; a failed
   * save is reported rather than silently kept.
   */
  dismiss(question: SecondReaderQuestion): void {
    const {draftHash} = this.state;
    const fingerprint = secondReaderQuestionFingerprint(question);
    const present = this.state.questions.some(
      (entry) => secondReaderQuestionFingerprint(entry) === fingerprint,
    );
    this.dismissedHere.add(fingerprint);
    this.update({
      questions: this.state.questions.filter(
        (entry) => secondReaderQuestionFingerprint(entry) !== fingerprint,
      ),
      ...(present ? {suppressed: this.state.suppressed + 1} : {}),
    });
    if (!draftHash) {
      this.options.showError(
        "Couldn’t save the dismissal. It stays hidden on this page.",
      );
      return;
    }
    Requests.axiosPost(ADMIN_URLS.ajaxAiSecondReaderDismissal(), {
      draftHash,
      itemId: this.options.getItemId(),
      question: {
        kind: question.kind,
        paragraph: question.paragraph,
        question: question.question,
      },
    }).catch(() => {
      this.options.showError(
        "Couldn’t save the dismissal. It stays hidden on this page.",
      );
    });
  }

  /** Move to the paragraph the question is about, in either editor mode. */
  select(question: SecondReaderQuestion): void {
    if (focusSecondReaderParagraph(question)) return;
    this.options.showError(
      "Couldn’t find that paragraph. The draft may have changed.",
    );
  }

  dispose(): void {
    this.disposed = true;
    this.requestVersion += 1;
  }
}
