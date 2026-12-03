import NSpell from "nspell";

import type {AiSpellingVariant} from "@/shared/AiSettings";

/**
 * The Hunspell dictionary files are imported as raw text so the checker runs
 * entirely in the browser: no spelling request leaves the page, and the
 * personal word list is applied locally on top of the bundled dictionary.
 * Vite splits each variant into its own chunk, loaded only when used.
 */
type RawTextModule = {default: string};

const cached = new Map<AiSpellingVariant, Promise<NSpell>>();

async function parseDictionary(
  aff: () => Promise<RawTextModule>,
  dic: () => Promise<RawTextModule>,
): Promise<NSpell> {
  const [affix, dictionary] = await Promise.all([aff(), dic()]);
  return new NSpell(affix.default, dictionary.default);
}

async function createDictionary(variant: AiSpellingVariant): Promise<NSpell> {
  if (variant === "uk") {
    return parseDictionary(
      () => import("@microfeed/dictionary-en-gb.aff?raw"),
      () => import("@microfeed/dictionary-en-gb.dic?raw"),
    );
  }
  return parseDictionary(
    () => import("@microfeed/dictionary-en-us.aff?raw"),
    () => import("@microfeed/dictionary-en-us.dic?raw"),
  );
}

/** Parse once per variant; the instance is read-only after construction. */
export function loadDictionary(variant: AiSpellingVariant): Promise<NSpell> {
  const existing = cached.get(variant);
  if (existing) return existing;
  const loading = createDictionary(variant);
  cached.set(variant, loading);
  return loading;
}
