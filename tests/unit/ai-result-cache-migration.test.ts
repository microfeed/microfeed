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

describe("AI result cache migration", () => {
  it("adds a disposable table without disturbing existing settings", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0025_ai_settings", "0028_proofreading", "0029_ai_task_models");
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant, task_models
        ) VALUES (1, 'https://ollama.com', 'gpt-oss:120b', 'cipher', '…1234',
          'Calm tone', 'uk', '{"seoDescription":"fast:8b"}')
      `).run();

      await apply(db, "0030_ai_result_cache");
      expect(db.prepare(
        `SELECT model, spelling_variant, task_models FROM ai_settings WHERE id = 1`,
      ).get()).toEqual({
        model: "gpt-oss:120b",
        spelling_variant: "uk",
        task_models: '{"seoDescription":"fast:8b"}',
      });

      // Distinct drafts and tasks keep distinct rows for the same item.
      const insert = db.prepare(
        `INSERT INTO ai_result_cache (task, item_id, content_hash, result)
         VALUES (?, ?, ?, ?)`,
      );
      insert.run("proofreading", "item01", "hash-one", '{"proposals":[]}');
      insert.run("proofreading", "item01", "hash-two", '{"proposals":[]}');
      insert.run("seoDescription", "item01", "hash-one", '{"description":"x","length":1}');
      expect(db.prepare(
        `SELECT task, item_id, content_hash FROM ai_result_cache
         ORDER BY task, item_id, content_hash`,
      ).all()).toEqual([
        {task: "proofreading", item_id: "item01", content_hash: "hash-one"},
        {task: "proofreading", item_id: "item01", content_hash: "hash-two"},
        {task: "seoDescription", item_id: "item01", content_hash: "hash-one"},
      ]);
      // The same key is unique, so a repeated write must update rather than
      // duplicate the row.
      expect(() =>
        insert.run("proofreading", "item01", "hash-one", '{"proposals":[]}')
      ).toThrow(/UNIQUE/u);
    } finally {
      db.close();
    }
  });
});
