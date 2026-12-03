import {fileURLToPath} from "node:url";
import type {Plugin} from "vite";

/**
 * The browser spell checker imports its Hunspell files as raw text. A virtual
 * specifier keeps the large dictionary files out of TypeScript's module graph,
 * which otherwise resolves and reparses them on every type check.
 */
const PACKAGES = {
  "en-gb": "dictionary-en-gb",
  "en-us": "dictionary-en",
} as const;
const RAW_DICTIONARY = /^@microfeed\/dictionary-(en-gb|en-us)\.(aff|dic)\?raw$/u;

export function spellDictionaryAssets(): Plugin {
  return {
    enforce: "pre",
    name: "microfeed-spell-dictionary-assets",
    resolveId(source) {
      const match = RAW_DICTIONARY.exec(source);
      if (!match) return null;
      const packageName = PACKAGES[match[1] as keyof typeof PACKAGES];
      const extension = match[2];
      return `${fileURLToPath(new URL(
        `../node_modules/${packageName}/index.${extension}`,
        import.meta.url,
      ))}?raw`;
    },
  };
}
