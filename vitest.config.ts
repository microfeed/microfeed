import {fileURLToPath} from "node:url";

import {defineConfig} from "vitest/config";

import {spellDictionaryAssets} from "./scripts/spell-dictionary-assets";

export default defineConfig({
  plugins: [spellDictionaryAssets()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    exclude: ["tests/worker/**", "node_modules/**", "dist/**"],
    globals: true,
    include: ["tests/unit/**/*.test.ts"],
  },
});
