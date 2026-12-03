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
    for (const statement of unstable_splitSqlQuery(sql)) {
      db.prepare(statement).run();
    }
  }
}

describe("house style migration", () => {
  it("adds the style configuration without disturbing AI settings", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0025_ai_settings", "0028_proofreading", "0034_house_style");
      db.prepare(`
        INSERT INTO ai_settings (
          id, base_url, model, api_key_ciphertext, api_key_hint,
          extra_instructions, spelling_variant
        ) VALUES (1, 'https://ollama.com', 'gpt-oss:120b', 'cipher', '…1234',
          'Calm tone', 'uk')
      `).run();

      expect(db.prepare(
        "SELECT spelling_variant, extra_instructions FROM ai_settings WHERE id = 1",
      ).get()).toEqual({
        extra_instructions: "Calm tone",
        spelling_variant: "uk",
      });

      db.prepare(`
        INSERT INTO house_style (
          id, spelling_variant, quote_style, dash_style, serial_comma,
          number_style, heading_capitalization, date_format
        ) VALUES (1, 'uk', 'curly', 'em', 'always', 'words', 'title', 'iso')
      `).run();
      expect(db.prepare("SELECT * FROM house_style WHERE id = 1").get())
        .toMatchObject({
          dash_style: "em",
          date_format: "iso",
          heading_capitalization: "title",
          number_style: "words",
          quote_style: "curly",
          serial_comma: "always",
          spelling_variant: "uk",
        });

      // A NULL convention is the opt-in state, not an error.
      db.prepare(
        "UPDATE house_style SET dash_style = NULL, date_format = NULL",
      ).run();
      expect(db.prepare(
        "SELECT dash_style, date_format FROM house_style WHERE id = 1",
      ).get()).toEqual({dash_style: null, date_format: null});
    } finally {
      db.close();
    }
  });

  it("rejects an unrecognized convention value", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0034_house_style");
      expect(() => db.prepare(
        "INSERT INTO house_style (id, quote_style) VALUES (1, 'smart')",
      ).run()).toThrow();
    } finally {
      db.close();
    }
  });

  it("keeps one exception per item, rule, occurrence, and context", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0034_house_style");
      const insert = db.prepare(`
        INSERT INTO style_exceptions (item_id, field, rule, original, context)
        VALUES (?, ?, ?, ?, ?)
      `);
      insert.run(
        "item-1", "description", "quote-style", "It's", "before\u0000after",
      );
      insert.run(
        "item-1", "description", "quote-style", "It's", "other\u0000context",
      );
      insert.run(
        "item-1", "title", "quote-style", "It's", "before\u0000after",
      );
      insert.run(
        "item-2", "description", "quote-style", "It's", "before\u0000after",
      );
      expect(() =>
        insert.run(
          "item-1", "description", "quote-style", "It's", "before\u0000after",
        )
      ).toThrow();
      expect(db.prepare(
        "SELECT COUNT(*) AS count FROM style_exceptions",
      ).get()).toEqual({count: 4});
      expect(db.prepare(
        "SELECT COUNT(*) AS count FROM style_exceptions WHERE item_id = 'item-1'",
      ).get()).toEqual({count: 3});
    } finally {
      db.close();
    }
  });
});
