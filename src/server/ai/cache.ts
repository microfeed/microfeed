import type {AiTask} from "@/shared/AiSettings";

/**
 * The two values every cache read and write is scoped to. `task` is added by
 * the task module, so a result produced for proofreading can never be returned
 * for the SEO description even when both saw the same text.
 */
export interface AiCacheTarget {
  database: D1Database;
  itemId: string;
}

export interface AiCacheScope extends AiCacheTarget {
  task: AiTask;
}

/**
 * A stable digest of a cache key. The hash is not a security boundary; it
 * exists so an edited draft misses and an unchanged one hits without comparing
 * the full text. The second reader also uses it to scope one dismissal to one
 * exact draft.
 */
export async function hashCacheKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Build the one cache key shape every task shares. The request context is part
 * of the key because the same draft answered by a different model, or with
 * different author preferences, is not the same result.
 */
export function aiCacheFingerprint(
  context: {extraInstructions: string; model: string},
  ...parts: string[]
): string {
  return JSON.stringify([
    context.model,
    context.extraInstructions,
    ...parts,
  ]);
}

function logCacheFailure(operation: "read" | "write", error: unknown): void {
  // The cache is an optimization: a storage failure must never turn a usable
  // model result into an error. Log only the error name; the draft and the
  // result never appear in a log line.
  const name = error instanceof Error ? error.name : "Error";
  console.error(`AI result cache ${operation} failed`, name);
}

/**
 * Read the result stored for exactly this key. A missing row, malformed JSON,
 * or a result the caller rejects is a miss; none of those is an error.
 */
async function readAiCache<T>(
  scope: AiCacheScope,
  key: string,
  accept: (value: unknown) => T | null,
): Promise<T | null> {
  const hash = await hashCacheKey(key);
  const row = await scope.database.prepare(
    `SELECT result FROM ai_result_cache
     WHERE task = ? AND item_id = ? AND content_hash = ?`,
  ).bind(scope.task, scope.itemId, hash).first<{result: string}>();
  if (!row) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.result);
  } catch {
    // A partially written or hand-edited row is discarded, not repaired.
    return null;
  }
  return accept(parsed);
}

/**
 * Store one result for the key that produced it. Distinct drafts keep
 * distinct rows, so moving between paragraphs does not evict an earlier
 * result, and writing the same key again refreshes only that entry.
 */
async function writeAiCache(
  scope: AiCacheScope,
  key: string,
  result: unknown,
): Promise<void> {
  const hash = await hashCacheKey(key);
  await scope.database.prepare(`
    INSERT INTO ai_result_cache (task, item_id, content_hash, result)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (task, item_id, content_hash) DO UPDATE SET
      result = excluded.result,
      updated_at = CURRENT_TIMESTAMP
  `).bind(scope.task, scope.itemId, hash, JSON.stringify(result)).run();
}

/**
 * Read, produce on a miss, and store. Storage failures degrade to a direct
 * model request or a slower next request; they never fail the current one.
 */
export async function cachedAiResult<T>(
  scope: AiCacheScope,
  key: string,
  accept: (value: unknown) => T | null,
  produce: () => Promise<T>,
): Promise<T> {
  let cached: T | null = null;
  try {
    cached = await readAiCache(scope, key, accept);
  } catch (error) {
    logCacheFailure("read", error);
  }
  if (cached !== null) return cached;
  const result = await produce();
  try {
    await writeAiCache(scope, key, result);
  } catch (error) {
    logCacheFailure("write", error);
  }
  return result;
}
