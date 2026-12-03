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

describe("AI request budget and availability migration", () => {
  it("adds a daily counter and task toggles without disturbing an existing row", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(
        db,
        "0025_ai_settings",
        "0028_proofreading",
        "0029_ai_task_models",
        "0030_ai_result_cache",
      );
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant, task_models
        ) VALUES (1, 'https://ollama.com', 'gpt-oss:120b', 'cipher', '…1234',
          'Calm tone', 'uk', '{"seoDescription":"fast:8b"}')
      `).run();

      await apply(db, "0031_ai_request_budget", "0032_ai_task_availability");
      expect(db.prepare(
        `SELECT model, spelling_variant, task_models, disabled_tasks,
                budget_day, budget_count
         FROM ai_settings WHERE id = 1`,
      ).get()).toEqual({
        model: "gpt-oss:120b",
        spelling_variant: "uk",
        task_models: '{"seoDescription":"fast:8b"}',
        disabled_tasks: null,
        budget_day: null,
        budget_count: 0,
      });

      db.prepare(`
        UPDATE ai_settings
        SET disabled_tasks = '["proofreading"]',
            budget_day = '2026-12-03',
            budget_count = 7
        WHERE id = 1
      `).run();

      // An older deployment writes every column it knows about; the columns it
      // does not know must survive that upsert untouched.
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant, task_models, updated_at
        ) VALUES (1, ?, ?, NULL, NULL, NULL, 'us', NULL, CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          base_url = excluded.base_url,
          model = excluded.model,
          api_key_ciphertext = excluded.api_key_ciphertext,
          api_key_hint = excluded.api_key_hint,
          extra_instructions = excluded.extra_instructions,
          spelling_variant = excluded.spelling_variant,
          task_models = excluded.task_models,
          updated_at = CURRENT_TIMESTAMP
      `).run("https://ollama.com", "other:1b");
      expect(db.prepare(
        `SELECT model, disabled_tasks, budget_day, budget_count
         FROM ai_settings WHERE id = 1`,
      ).get()).toEqual({
        model: "other:1b",
        disabled_tasks: '["proofreading"]',
        budget_day: "2026-12-03",
        budget_count: 7,
      });

      // A first-time row from an old writer still gets a usable zero count.
      db.prepare("DELETE FROM ai_settings").run();
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant
        ) VALUES (1, 'https://ollama.com', 'gpt-oss:120b', NULL, NULL, NULL, 'us')
      `).run();
      expect(db.prepare(
        "SELECT disabled_tasks, budget_day, budget_count FROM ai_settings WHERE id = 1",
      ).get()).toEqual({
        disabled_tasks: null,
        budget_day: null,
        budget_count: 0,
      });
    } finally {
      db.close();
    }
  });
});
