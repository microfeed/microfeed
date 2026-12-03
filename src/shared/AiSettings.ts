export const AI_DEFAULT_BASE_URL = "https://ollama.com";
export const AI_DEFAULT_MODEL = "gpt-oss:120b";
export const AI_MAX_EXTRA_INSTRUCTIONS = 500;
export const AI_SEO_MIN_LENGTH = 120;
export const AI_SEO_MAX_LENGTH = 140;
export const AI_SEO_MAX_SOURCE_CHARACTERS = 6000;
export const AI_MAX_PERSONAL_WORDS = 200;
export const AI_MAX_PERSONAL_WORD_LENGTH = 64;

export const AI_SPELLING_VARIANTS = ["us", "uk"] as const;
export type AiSpellingVariant = typeof AI_SPELLING_VARIANTS[number];

export const AI_SPELLING_VARIANT_LABELS: Record<AiSpellingVariant, string> = {
  uk: "UK English",
  us: "US English",
};

/** Saved connection details as shown to the browser. The key is never included. */
export interface AiSettingsView {
  apiKeyConfigured: boolean;
  apiKeyHint: string | null;
  baseUrl: string;
  encryptionAvailable: boolean;
  extraInstructions: string;
  model: string;
  personalWords: string[];
  spellingVariant: AiSpellingVariant;
}

export interface AiSettingsInput {
  /** Omit to keep the saved key, empty string to remove it. */
  apiKey?: string;
  baseUrl?: string;
  extraInstructions?: string;
  model?: string;
  /** Replaces the whole personal dictionary when present. */
  personalWords?: string[];
  spellingVariant?: string;
}

export interface AiSeoDescriptionResult {
  description: string;
  length: number;
}

export const AI_SEO_TARGET_LENGTH = Math.round(
  (AI_SEO_MIN_LENGTH + AI_SEO_MAX_LENGTH) / 2,
);
export const AI_MAX_API_KEY_LENGTH = 500;
export const AI_MAX_MODEL_LENGTH = 200;
export const AI_MAX_TITLE_CHARACTERS = 300;

export function isWithinSeoRange(text: string): boolean {
  const length = characterLength(text);
  return length >= AI_SEO_MIN_LENGTH && length <= AI_SEO_MAX_LENGTH;
}

export function characterLength(text: string): number {
  return Array.from(text).length;
}

/** Collapse whitespace and strip wrapping quotes models like to add. */
export function cleanGeneratedDescription(text: string): string {
  return text.replace(/\s+/gu, " ").trim()
    .replace(/^["'“‘`]+|["'”’`]+$/gu, "").trim();
}

/**
 * Trim to the limit, preferring a word boundary that keeps the text at or
 * above the minimum so a trimmed answer can still be in range.
 */
export function fitDescription(text: string, max = AI_SEO_MAX_LENGTH): string {
  const characters = Array.from(text);
  if (characters.length <= max) return text;
  const clipped = characters.slice(0, max).join("");
  const boundary = clipped.search(/\s\S*$/u);
  const base = boundary >= AI_SEO_MIN_LENGTH ? clipped.slice(0, boundary) : clipped;
  return base.replace(/[\s,;:–—-]+$/u, "");
}

export const PERSONAL_WORD_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}'’.-]*$/u;

/** One entry as it is stored: trimmed, at most one internal space. */
export function normalizePersonalWord(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

export function isSpellingVariant(value: unknown): value is AiSpellingVariant {
  return typeof value === "string" &&
    (AI_SPELLING_VARIANTS as readonly string[]).includes(value);
}

/**
 * Validate and deduplicate the whole personal dictionary. Entries are kept in
 * the author's casing for display, and compared case-insensitively everywhere.
 */
export function normalizePersonalWords(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  for (const value of values) {
    const word = normalizePersonalWord(value);
    if (!word) continue;
    const key = word.toLocaleLowerCase();
    if (seen.has(key)) continue;
    if (
      Array.from(word).length > AI_MAX_PERSONAL_WORD_LENGTH ||
      !PERSONAL_WORD_PATTERN.test(word)
    ) {
      throw new Error(
        `“${word}” is not a single word. Use letters, apostrophes, or hyphens.`,
      );
    }
    seen.add(key);
    if (words.length >= AI_MAX_PERSONAL_WORDS) {
      throw new Error(
        `Use at most ${AI_MAX_PERSONAL_WORDS} personal words.`,
      );
    }
    words.push(word);
  }
  return words;
}
