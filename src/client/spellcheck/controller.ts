import type {AiSpellingVariant} from "@/shared/AiSettings";
import {
  extractProofreadingText,
  type ProofreadingProposal,
} from "@/shared/Proofreading";

import {checkSpelling} from "./Spellchecker";
import {loadDictionary} from "./dictionaries";

const DEBOUNCE_MS = 450;

export interface ProofreadingSettings {
  personalWords: string[];
  spellingVariant: AiSpellingVariant;
}

export interface SpellcheckState {
  dictionaryWords: Record<string, string>;
  error?: string;
  misspelledWords: string[];
  proposals: ProofreadingProposal[];
}

const EMPTY_STATE: SpellcheckState = {
  dictionaryWords: {},
  misspelledWords: [],
  proposals: [],
};

/**
 * Debounced local spelling for the editor. The dictionary is parsed once per
 * variant and every check runs in the page: the draft never leaves the browser
 * for spelling, and the personal word list is applied on top of the dictionary.
 */
export default class SpellcheckController {
  private disposed = false;
  private html = "";
  private initialized = false;
  private sequence = 0;
  private settings: ProofreadingSettings;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    settings: ProofreadingSettings,
    private readonly onChange: (state: SpellcheckState) => void,
  ) {
    this.settings = settings;
  }

  setSettings(settings: ProofreadingSettings): void {
    this.settings = settings;
    this.sequence += 1;
    this.schedule();
  }

  setHtml(html: string): void {
    if (this.initialized && html === this.html) return;
    this.html = html;
    this.initialized = true;
    this.sequence += 1;
    this.schedule();
  }

  dispose(): void {
    this.disposed = true;
    this.sequence += 1;
    if (this.timer !== undefined) clearTimeout(this.timer);
  }

  private schedule(): void {
    if (this.disposed) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.check();
    }, DEBOUNCE_MS);
  }

  private async check(): Promise<void> {
    const sequence = ++this.sequence;
    const html = this.html;
    const settings = this.settings;
    try {
      const dictionary = await loadDictionary(settings.spellingVariant);
      if (this.disposed || sequence !== this.sequence) return;
      const result = checkSpelling(extractProofreadingText(html), {
        dictionary,
        personalWords: settings.personalWords,
      });
      if (this.disposed || sequence !== this.sequence) return;
      this.onChange(result);
    } catch (error) {
      if (this.disposed || sequence !== this.sequence) return;
      // A dictionary that cannot load should not spin forever. The grammar
      // suggestions still work, and the panel says why underlines are absent.
      console.error("Spellcheck could not run", error);
      this.onChange({
        ...EMPTY_STATE,
        error: "Spelling couldn’t start in this browser. Grammar checks still work.",
      });
    }
  }
}
