import {
  PROOFREADING_CATEGORIES,
  PROOFREADING_MAX_EDIT_DISTANCE,
  editDistance,
  isRangeExcluded,
  occurrenceOffsets,
  proposalFingerprint,
  type ProofreadingProposal,
  type ProofreadingSource,
} from "@/shared/Proofreading";

/** Enough local suggestions for a long post without flooding the panel. */
const MAX_LOCAL_PROPOSALS = 100;
/** Generating suggestions for many unknown words is the expensive part. */
const MAX_SUGGESTION_ATTEMPTS = 12;
const MAX_CONTEXT_CHARACTERS = 160;
const WORD_PATTERN = /[\p{L}\p{M}]+(?:[.'’\u2010-\u2015-][\p{L}\p{M}]+)*/gu;

/**
 * Suggestions are deterministic for a dictionary, so the same name across a
 * draft is only expensive once. The WeakMap keeps one cache per loaded
 * dictionary without coupling this module to a spelling variant.
 */
const SUGGESTION_CACHE = new WeakMap<
  SpellDictionary,
  Map<string, Suggestion | null>
>();

/** The read-only part of nspell this module needs. */
export interface SpellDictionary {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

export interface SpellcheckResult {
  /** Fingerprint of a local proposal to the word that caused it. */
  dictionaryWords: Record<string, string>;
  /** Distinct unknown words, for the editor's underlines. */
  misspelledWords: string[];
  proposals: ProofreadingProposal[];
}

/**
 * Underlined words that have no proposal the author can act on. A word that
 * produced a suggestion stays out of this list even after the author rejects
 * it, because the rejection is a decision, not a missing suggestion.
 */
export function unresolvedSpellingWords(
  result: Pick<SpellcheckResult, "dictionaryWords" | "misspelledWords">,
): string[] {
  const proposed = new Set(
    Object.values(result.dictionaryWords).map((word) => normalizedWord(word)),
  );
  return result.misspelledWords.filter(
    (word) => !proposed.has(normalizedWord(word)),
  );
}

/**
 * Words that should still be underlined. Rejecting a suggestion hides both
 * its replacement and its underline, so the same misspelling does not look
 * actionable after the author has dismissed it.
 */
export function spellingWordsForHighlight(
  result: Pick<SpellcheckResult, "dictionaryWords" | "misspelledWords">,
  rejectedFingerprints: ReadonlySet<string>,
): string[] {
  const suppressed = new Set(
    Object.entries(result.dictionaryWords)
      .filter(([fingerprint]) => rejectedFingerprints.has(fingerprint))
      .map(([, word]) => normalizedWord(word)),
  );
  return result.misspelledWords.filter(
    (word) => !suppressed.has(normalizedWord(word)),
  );
}

interface Suggestion {
  distance: number;
  replacement: string;
}

function normalizedWord(word: string): string {
  return word.replaceAll("’", "'").toLocaleLowerCase();
}

/** Accept “U.S.” as the same personal entry as the token “U.S”. */
function personalWordKey(word: string): string {
  return normalizedWord(word).replace(/[.'’]+$/u, "");
}

function isAcronym(word: string): boolean {
  return word.length > 1 && word === word.toLocaleUpperCase() &&
    /\p{L}/u.test(word);
}

/**
 * A capitalized word in the middle of a sentence is almost always a name or a
 * product. Guessing at it is how a checker annoys an author, so it is
 * underlined but not offered a replacement.
 */
function isSentenceStart(text: string, start: number): boolean {
  let index = start - 1;
  while (index >= 0 && /\s/u.test(text[index] ?? "")) index -= 1;
  if (index < 0) return true;
  return /[.!?…:;\n]/u.test(text[index] ?? "");
}

function canSuggestReplacement(
  word: string,
  text: string,
  start: number,
): boolean {
  const lowercase = word.toLocaleLowerCase();
  if (word === lowercase) return true;
  return isSentenceStart(text, start);
}

function matchesCase(source: string, replacement: string): string {
  if (source.length > 1 && source === source.toLocaleUpperCase()) {
    return replacement.toLocaleUpperCase();
  }
  const first = Array.from(source)[0] ?? "";
  if (first && first === first.toLocaleUpperCase()) {
    const [head = "", ...rest] = Array.from(replacement);
    return head.toLocaleUpperCase() + rest.join("");
  }
  return replacement;
}

/** A swapped pair of adjacent letters is the commonest hands-on-keyboard slip. */
function isAdjacentTransposition(left: string, right: string): boolean {
  const a = Array.from(left);
  const b = Array.from(right);
  if (a.length !== b.length) return false;
  const differing: number[] = [];
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) differing.push(index);
  }
  return differing.length === 2 &&
    differing[1] === (differing[0] ?? 0) + 1 &&
    a[differing[0]!] === b[differing[1]!] &&
    a[differing[1]!] === b[differing[0]!];
}

function suggestionCache(
  dictionary: SpellDictionary,
): Map<string, Suggestion | null> {
  let cache = SUGGESTION_CACHE.get(dictionary);
  if (!cache) {
    cache = new Map();
    SUGGESTION_CACHE.set(dictionary, cache);
  }
  return cache;
}

/** `undefined` means the word has not been checked yet; `null` means no fit. */
function cachedSuggestion(
  dictionary: SpellDictionary,
  word: string,
): Suggestion | null | undefined {
  const cache = suggestionCache(dictionary);
  return cache.has(word) ? cache.get(word) : undefined;
}

function suggestionFor(
  word: string,
  dictionary: SpellDictionary,
): Suggestion | null {
  const cache = suggestionCache(dictionary);
  const cached = cachedSuggestion(dictionary, word);
  if (cached !== undefined) return cached;
  const candidates = dictionary.suggest(word)
    .filter((candidate) =>
      candidate.length > 0 &&
      candidate.length <= 40 &&
      !/\s/u.test(candidate) &&
      normalizedWord(candidate) !== normalizedWord(word)
    );
  let best: Suggestion | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const distance = editDistance(
      normalizedWord(word),
      normalizedWord(candidate),
      PROOFREADING_MAX_EDIT_DISTANCE,
    );
    if (distance > PROOFREADING_MAX_EDIT_DISTANCE) continue;
    const score = isAdjacentTransposition(
      normalizedWord(word),
      normalizedWord(candidate),
    )
      ? 0
      : distance;
    if (score < bestScore) {
      best = {distance: score, replacement: candidate};
      bestScore = score;
      if (score === 0) break;
    }
  }
  if (cache.size > 2_000) cache.clear();
  cache.set(word, best);
  return best;
}

/**
 * Extend a repeated misspelling into the shortest unique surrounding phrase.
 * Without this, the same typo twice would carry the same `original` and every
 * proposal would be ambiguous; with it, accepting still changes only the word.
 */
function uniqueSpan(
  text: string,
  start: number,
  end: number,
  replacement: string,
): {original: string; replacement: string} | null {
  const word = text.slice(start, end);
  if (occurrenceOffsets(text, word).length === 1) {
    return {original: word, replacement};
  }
  let left = start;
  let right = end;
  for (let step = 0; step < 6; step += 1) {
    const nextRight = text.indexOf(" ", right);
    const nextLeft = text.lastIndexOf(" ", left - 1);
    if (nextRight >= 0 && (right - left) < MAX_CONTEXT_CHARACTERS) {
      right = nextRight + 1;
    } else if (nextLeft >= 0) {
      left = nextLeft + 1;
    } else {
      break;
    }
    const original = text.slice(left, right);
    if (original.length > MAX_CONTEXT_CHARACTERS) break;
    if (occurrenceOffsets(text, original).length === 1) {
      const offset = start - left;
      return {
        original,
        replacement: original.slice(0, offset) + replacement +
          original.slice(offset + word.length),
      };
    }
  }
  // The phrase could not be made unique; the editor will present the word as
  // a manual fix instead of applying it to the wrong occurrence.
  return {original: word, replacement};
}

function proposeForWord(
  text: string,
  start: number,
  end: number,
  word: string,
  replacement: string,
  distance: number,
): ProofreadingProposal | null {
  const span = uniqueSpan(text, start, end, replacement);
  if (!span) return null;
  const category = distance <= 1
    ? PROOFREADING_CATEGORIES.TYPO
    : PROOFREADING_CATEGORIES.SPELLING;
  return {
    category,
    original: span.original,
    reason: `“${word}” looks like “${replacement}”.`,
    replacement: span.replacement,
  };
}

/**
 * Check the source locally with a dictionary and the author's personal words.
 * Unknown words without a close suggestion are underlined but not proposed:
 * under-reporting is the deliberate default, because a guess costs the author
 * a decision and a wrong acceptance costs the text.
 */
export function checkSpelling(
  source: ProofreadingSource,
  options: {
    dictionary: SpellDictionary;
    personalWords?: readonly string[];
  },
): SpellcheckResult {
  const personal = new Set(
    (options.personalWords ?? []).map((word) => personalWordKey(word)),
  );
  const misspelled = new Set<string>();
  const proposals: ProofreadingProposal[] = [];
  const dictionaryWords: Record<string, string> = {};
  const seen = new Set<string>();
  let suggestionAttempts = 0;

  for (const match of source.text.matchAll(WORD_PATTERN)) {
    const word = match[0];
    const start = match.index ?? 0;
    const end = start + word.length;
    if (isRangeExcluded(source.excluded, start, end)) continue;
    const normalized = normalizedWord(word);
    if (normalized.length < 3 || isAcronym(word) || personal.has(normalized)) {
      continue;
    }
    const possessive = normalized.replace(/['’]s$/u, "");
    if (
      possessive !== normalized &&
      (personal.has(possessive) || options.dictionary.correct(possessive))
    ) {
      continue;
    }
    if (options.dictionary.correct(normalized)) continue;
    // A hyphenated or dotted name is one dictionary entry above; when it is
    // not known as a whole, all of its known parts make it acceptable.
    const parts = normalized.split(/[.'’\u2010-\u2015-]/u).filter(Boolean);
    if (
      parts.length > 1 &&
      parts.every((part) =>
        part.length < 3 || personal.has(part) || options.dictionary.correct(part)
      )
    ) {
      continue;
    }
    // A cached suggestion is free, so it never consumes this pass's budget.
    let suggestion = cachedSuggestion(options.dictionary, normalized);
    if (
      suggestion === undefined &&
      suggestionAttempts < MAX_SUGGESTION_ATTEMPTS &&
      normalized.length <= 24 &&
      canSuggestReplacement(word, source.text, start)
    ) {
      suggestionAttempts += 1;
      suggestion = suggestionFor(normalized, options.dictionary);
    }
    if (suggestion === undefined) suggestion = null;
    if (!suggestion) {
      misspelled.add(word);
      continue;
    }
    misspelled.add(word);
    const proposal = proposeForWord(
      source.text,
      start,
      end,
      word,
      matchesCase(word, suggestion.replacement),
      suggestion.distance,
    );
    if (!proposal) continue;
    const fingerprint = proposalFingerprint(proposal);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    dictionaryWords[fingerprint] = word;
    proposals.push(proposal);
    if (proposals.length >= MAX_LOCAL_PROPOSALS) break;
  }

  return {
    dictionaryWords,
    misspelledWords: [...misspelled],
    proposals,
  };
}
