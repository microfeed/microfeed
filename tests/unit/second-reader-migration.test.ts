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

const DRAFT_A = "a".repeat(64);
const DRAFT_B = "b".repeat(64);
const QUESTION = "Is this repeated?";

describe("second reader migration", () => {
  it("keeps one dismissal per item, draft, and question", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0035_second_reader");
      const insert = db.prepare(`
        INSERT INTO second_reader_dismissals
          (item_id, draft_hash, kind, paragraph, question)
        VALUES (?, ?, ?, ?, ?)
      `);
      insert.run("item-1", DRAFT_A, "repetition", 2, QUESTION);
      expect(() =>
        insert.run("item-1", DRAFT_A, "repetition", 2, QUESTION)
      ).toThrow();
      // The same observation is new once the draft changes, which is what
      // "dismissed for this draft" means.
      insert.run("item-1", DRAFT_B, "repetition", 2, QUESTION);
      // A decision about one item does not silence another item.
      insert.run("item-2", DRAFT_A, "repetition", 2, QUESTION);
      expect(db.prepare(
        "SELECT COUNT(*) AS count FROM second_reader_dismissals",
      ).get()).toEqual({count: 3});
      expect(db.prepare(
        "SELECT COUNT(*) AS count FROM second_reader_dismissals " +
          "WHERE item_id = 'item-1' AND draft_hash = ?",
      ).get(DRAFT_A)).toEqual({count: 1});
    } finally {
      db.close();
    }
  });

  it("rejects an unknown kind and a non-positive paragraph", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      await apply(db, "0035_second_reader");
      const insert = db.prepare(`
        INSERT INTO second_reader_dismissals
          (item_id, draft_hash, kind, paragraph, question)
        VALUES (?, ?, ?, ?, ?)
      `);
      expect(() =>
        insert.run("item-1", DRAFT_A, "style", 1, QUESTION)
      ).toThrow();
      expect(() =>
        insert.run("item-1", DRAFT_A, "repetition", 0, QUESTION)
      ).toThrow();
    } finally {
      db.close();
    }
  });
});
