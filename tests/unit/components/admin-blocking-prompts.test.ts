import {readdir, readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

import {describe, expect, it} from "vitest";

const adminComponents = fileURLToPath(
  new URL("../../../src/components/admin", import.meta.url),
);

async function componentFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {withFileTypes: true});
  const files = await Promise.all(entries.map(async (entry) => {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) return componentFiles(filename);
    return /\.tsx?$/u.test(entry.name) ? [filename] : [];
  }));
  return files.flat();
}

/**
 * `window.confirm` and `window.prompt` block the page and cannot name the
 * action, so admin flows use the shared in-app dialogs instead.
 */
describe("admin confirmations", () => {
  it("never falls back to a blocking browser prompt", async () => {
    const blocking = /\bwindow\.(?:confirm|prompt)\s*\(/u;
    const bare = /(?<![.\w])(?:confirm|prompt)\s*\(/u;
    const offenders: string[] = [];

    for (const filename of await componentFiles(adminComponents)) {
      const contents = await readFile(filename, "utf8");
      if (!blocking.test(contents) && !bare.test(contents)) continue;
      offenders.push(path.relative(adminComponents, filename));
    }

    expect(offenders).toEqual([]);
  });
});
