import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {describe, expect, it} from "vitest";
import {unstable_splitSqlQuery} from "wrangler";

async function apply(db: DatabaseSync, ...names: string[]): Promise<void> {
  for (const name of names) {
    const sql = await readFile(
      new URL(`../../migrations/${name}.sql`, import.meta.url),
      "utf8",
    );
    // Use the same statement splitting Wrangler sends to D1.
    for (const statement of unstable_splitSqlQuery(sql)) {
      db.prepare(statement).run();
    }
  }
}

describe("AI task model migration", () => {
  it("adds overrides without disturbing an existing row or an old writer", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0025_ai_settings", "0028_proofreading");
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant
        ) VALUES (1, 'https://ollama.com', 'gpt-oss:120b', 'cipher', '…1234',
          'Calm tone', 'uk')
      `).run();

      await apply(db, "0029_ai_task_models");
      expect(db.prepare(
        "SELECT model, spelling_variant, task_models FROM ai_settings WHERE id = 1",
      ).get()).toEqual({
        model: "gpt-oss:120b",
        spelling_variant: "uk",
        task_models: null,
      });

      db.prepare("UPDATE ai_settings SET task_models = ? WHERE id = 1")
        .run('{"seoDescription":"fast:8b"}');
      // An older deployment writes every column it knows about; the column it
      // does not know must survive that upsert untouched.
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant, updated_at
        ) VALUES (1, ?, ?, NULL, NULL, NULL, 'us', CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          base_url = excluded.base_url,
          model = excluded.model,
          api_key_ciphertext = excluded.api_key_ciphertext,
          api_key_hint = excluded.api_key_hint,
          extra_instructions = excluded.extra_instructions,
          spelling_variant = excluded.spelling_variant,
          updated_at = CURRENT_TIMESTAMP
      `).run("https://ollama.com", "other:1b");
      expect(db.prepare(
        "SELECT model, task_models FROM ai_settings WHERE id = 1",
      ).get()).toEqual({
        model: "other:1b",
        task_models: '{"seoDescription":"fast:8b"}',
      });
    } finally {
      db.close();
    }
  });
});
