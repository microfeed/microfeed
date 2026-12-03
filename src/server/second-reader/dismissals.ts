import {
  secondReaderQuestionFingerprint,
  type SecondReaderQuestionAnchor,
} from "@/shared/SecondReader";

interface DismissalRow extends Record<string, unknown> {
  kind: string;
  paragraph: number;
  question: string;
}

/**
 * The questions the author dismissed for exactly this draft. A dismissal is
 * scoped to the draft hash as well as the item, so editing the item brings the
 * observation back rather than suppressing it forever.
 */
export async function listDismissedQuestionFingerprints(
  database: D1Database,
  itemId: string,
  draftHash: string,
): Promise<string[]> {
  const result = await database.prepare(
    "SELECT kind, paragraph, question FROM second_reader_dismissals " +
      "WHERE item_id = ? AND draft_hash = ? ORDER BY created_at, id",
  ).bind(itemId, draftHash).all<DismissalRow>();
  return result.results.map((row) =>
    secondReaderQuestionFingerprint({
      // The table's CHECK constraint accepts only the four known kinds.
      kind: row.kind as SecondReaderQuestionAnchor["kind"],
      paragraph: row.paragraph,
      question: row.question,
    })
  );
}

/**
 * Remember one dismissal for this item and this draft. The unique key makes a
 * repeated click harmless, and the row is disposable: deleting every dismissal
 * costs re-reading a few questions, never item content.
 */
export async function recordDismissedQuestion(
  database: D1Database,
  itemId: string,
  draftHash: string,
  question: SecondReaderQuestionAnchor,
): Promise<void> {
  await database.prepare(`
    INSERT INTO second_reader_dismissals
      (item_id, draft_hash, kind, paragraph, question)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (item_id, draft_hash, kind, paragraph, question) DO NOTHING
  `).bind(
    itemId,
    draftHash,
    question.kind,
    question.paragraph,
    question.question,
  ).run();
}
