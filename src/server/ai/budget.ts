import {
  AI_DAILY_REQUEST_LIMIT,
  aiBudgetExhaustedMessage,
  describeAiBudget,
  type AiBudgetView,
} from "@/shared/AiSettings";

import {AiUnavailableError} from "./errors";

/** The UTC date a request belongs to, so the counter rolls over on its own. */
export function aiBudgetDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Today's count as the settings view reports it. A row from an earlier day
 * reads as zero, the same rule the conditional update applies.
 */
export function budgetFromRow(
  row: {budget_count: number | null; budget_day: string | null} | null,
  now: Date = new Date(),
): AiBudgetView {
  const used = row?.budget_day === aiBudgetDay(now)
    ? Number(row.budget_count ?? 0)
    : 0;
  return describeAiBudget(used);
}

/**
 * Count one request before it is sent. The update is conditional, so the
 * limit holds even when two requests race; a zero-row update means today's
 * count is already at the limit and the request must not go out.
 *
 * The count is incremented before the network call and is never rolled back,
 * because a failing or timing-out request still consumes the upstream quota
 * this budget exists to protect.
 */
export async function consumeAiRequest(
  database: D1Database,
  now: Date = new Date(),
): Promise<void> {
  const day = aiBudgetDay(now);
  const result = await database.prepare(`
    UPDATE ai_settings
    SET budget_day = ?,
        budget_count = CASE WHEN budget_day = ? THEN COALESCE(budget_count, 0) + 1 ELSE 1 END
    WHERE id = 1
      AND (budget_day IS NOT ? OR COALESCE(budget_count, 0) < ?)
  `).bind(day, day, day, AI_DAILY_REQUEST_LIMIT).run();

  if ((result.meta.changes ?? 0) === 0) {
    throw new AiUnavailableError(aiBudgetExhaustedMessage());
  }
}
