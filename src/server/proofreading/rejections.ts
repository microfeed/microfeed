import {
  proposalFingerprint,
  type ProofreadingProposal,
} from "@/shared/Proofreading";

interface RejectionRow extends Record<string, unknown> {
  category: string;
  original: string;
  replacement: string;
}

export async function listRejections(
  database: D1Database,
  itemId: string,
): Promise<RejectionRow[]> {
  const result = await database.prepare(
    "SELECT original, replacement, category " +
      "FROM proofreading_rejections WHERE item_id = ? " +
      "ORDER BY created_at, id",
  ).bind(itemId).all<RejectionRow>();
  return result.results;
}

export async function listRejectionFingerprints(
  database: D1Database,
  itemId: string,
): Promise<string[]> {
  const rows = await listRejections(database, itemId);
  return rows.map((row) => proposalFingerprint({
    category: row.category as ProofreadingProposal["category"],
    original: row.original,
    replacement: row.replacement,
  }));
}

/**
 * Remember one rejection for this item. The unique key makes a repeated click
 * harmless, and the row is scoped to the item rather than the draft hash so a
 * rejection survives an edit that does not touch the rejected span.
 */
export async function recordRejection(
  database: D1Database,
  itemId: string,
  proposal: ProofreadingProposal,
): Promise<void> {
  await database.prepare(`
    INSERT INTO proofreading_rejections
      (item_id, original, replacement, category)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (item_id, original, replacement, category) DO NOTHING
  `).bind(
    itemId,
    proposal.original,
    proposal.replacement,
    proposal.category,
  ).run();
}
