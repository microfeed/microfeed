import {decryptWebhookSecret, encryptWebhookSecret} from "@/server/webhooks/crypto";
import {
  AI_DEFAULT_BASE_URL,
  AI_DEFAULT_MODEL,
  AI_MAX_API_KEY_LENGTH,
  AI_MAX_EXTRA_INSTRUCTIONS,
  AI_TASKS,
  type AiSettingsInput,
  type AiSettingsView,
  type AiSpellingVariant,
  type AiTaskModels,
  isSpellingVariant,
  isValidModelName,
  normalizeModelName,
  normalizePersonalWords,
  normalizeTaskModels,
} from "@/shared/AiSettings";
import type {AiTransport} from "./client";
import {AiRequestError, AiUnavailableError} from "./errors";

interface AiRow extends Record<string, unknown> {
  api_key_ciphertext: string | null;
  api_key_hint: string | null;
  base_url: string;
  extra_instructions: string | null;
  model: string;
  spelling_variant: string;
  task_models: string | null;
}

export interface ProofreadingSettings {
  personalWords: string[];
  spellingVariant: AiSpellingVariant;
}

/**
 * The prefix only keeps this key distinct from other values derived from
 * BETTER_AUTH_SECRET; anyone who knows that secret can still derive it.
 * Rotating BETTER_AUTH_SECRET makes the saved key unreadable; re-enter it.
 */
function encryptionSecret(runtimeEnv: Env): string {
  const secret = runtimeEnv.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    throw new AiUnavailableError(
      "This deployment has no encryption secret, so an API key cannot be stored safely.",
    );
  }
  return `microfeed:ai-settings:v1:${secret}`;
}

export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new AiRequestError("Enter a full address such as https://ollama.com.");
  }
  if (url.protocol !== "https:") {
    throw new AiRequestError("The address must start with https:// so the key is encrypted in transit.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new AiRequestError("The address must not include credentials, a query, or a fragment.");
  }
  return url.toString().replace(/\/+$/u, "");
}

function rowFromDb(database: D1Database): Promise<AiRow | null> {
  return database.prepare("SELECT * FROM ai_settings WHERE id = 1").first<AiRow>();
}

/** Turn a shared validation failure into the client error the settings UI shows. */
function validated<T>(action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (error instanceof AiRequestError) throw error;
    throw new AiRequestError(
      error instanceof Error ? error.message : "Invalid AI setting.",
    );
  }
}

/**
 * Overrides are written through `normalizeTaskModels`. A stored value that
 * could not have passed that validation — a manual edit, or a restored snapshot
 * — is ignored rather than sent to the service, so the configured model still
 * works. Malformed JSON is ignored for the same reason.
 */
function taskModelsFromRow(raw: unknown): AiTaskModels {
  if (typeof raw !== "string" || !raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const stored = parsed as Record<string, unknown>;
  const models: AiTaskModels = {};
  for (const task of AI_TASKS) {
    const model = stored[task];
    if (typeof model === "string" && isValidModelName(model)) {
      models[task] = model.trim();
    }
  }
  return models;
}

export async function listPersonalWords(
  database: D1Database,
): Promise<string[]> {
  const result = await database.prepare(
    "SELECT word FROM spelling_dictionary ORDER BY word COLLATE NOCASE",
  ).all<{word: string}>();
  return result.results.map((row) => row.word);
}

/**
 * The proofreading settings the editor and the settings page need. Kept
 * separate from the AI connection view so the editor never receives the
 * encrypted-key metadata it cannot use.
 */
export async function getProofreadingSettings(
  database: D1Database,
): Promise<ProofreadingSettings> {
  const [row, personalWords] = await Promise.all([
    rowFromDb(database),
    listPersonalWords(database),
  ]);
  return {
    personalWords,
    spellingVariant: isSpellingVariant(row?.spelling_variant)
      ? row.spelling_variant
      : "us",
  };
}

export async function getAiSettingsView(
  runtimeEnv: Env,
): Promise<AiSettingsView> {
  const [row, personalWords] = await Promise.all([
    rowFromDb(runtimeEnv.FEED_DB),
    listPersonalWords(runtimeEnv.FEED_DB),
  ]);
  return {
    apiKeyConfigured: Boolean(row?.api_key_ciphertext),
    apiKeyHint: row?.api_key_ciphertext ? row.api_key_hint : null,
    baseUrl: row?.base_url ?? AI_DEFAULT_BASE_URL,
    encryptionAvailable: Boolean(runtimeEnv.BETTER_AUTH_SECRET?.trim()),
    extraInstructions: row?.extra_instructions ?? "",
    model: row?.model ?? AI_DEFAULT_MODEL,
    personalWords,
    spellingVariant: isSpellingVariant(row?.spelling_variant)
      ? row.spelling_variant
      : "us",
    taskModels: taskModelsFromRow(row?.task_models),
  };
}

export async function saveAiSettings(
  runtimeEnv: Env,
  input: AiSettingsInput,
): Promise<AiSettingsView> {
  const row = await rowFromDb(runtimeEnv.FEED_DB);
  const baseUrl = normalizeBaseUrl(
    input.baseUrl ?? row?.base_url ?? AI_DEFAULT_BASE_URL,
  );
  const model = validated(() =>
    normalizeModelName(input.model ?? row?.model ?? AI_DEFAULT_MODEL)
  );
  const requestedTaskModels = input.taskModels;
  // Absent means this caller does not manage overrides, so the column is left
  // alone below; an older tab cannot erase a newer save by omitting the field.
  const taskModels = requestedTaskModels === undefined
    ? undefined
    : validated(() => normalizeTaskModels(requestedTaskModels));
  const extraInstructions = (input.extraInstructions ??
    row?.extra_instructions ?? "").trim();
  if (Array.from(extraInstructions).length > AI_MAX_EXTRA_INSTRUCTIONS) {
    throw new AiRequestError(
      `Extra instructions can be up to ${AI_MAX_EXTRA_INSTRUCTIONS} characters.`,
    );
  }
  const spellingVariant = input.spellingVariant ?? row?.spelling_variant ?? "us";
  if (!isSpellingVariant(spellingVariant)) {
    throw new AiRequestError("Choose US or UK spelling.");
  }
  let personalWords: string[] | undefined;
  if (input.personalWords !== undefined) {
    try {
      personalWords = normalizePersonalWords(input.personalWords);
    } catch (error) {
      throw new AiRequestError(
        error instanceof Error ? error.message : "Invalid personal word.",
      );
    }
  }

  let ciphertext = row?.api_key_ciphertext ?? null;
  let hint = row?.api_key_hint ?? null;
  if (input.apiKey !== undefined) {
    const apiKey = input.apiKey.trim();
    if (!apiKey) {
      ciphertext = null;
      hint = null;
    } else {
      if (apiKey.length > AI_MAX_API_KEY_LENGTH || /\s/u.test(apiKey)) {
        throw new AiRequestError("That does not look like a valid API key.");
      }
      ciphertext = await encryptWebhookSecret(apiKey, encryptionSecret(runtimeEnv));
      hint = `…${apiKey.slice(-4)}`;
    }
  }
  // A new address would send the saved key somewhere new; require re-entry.
  if (row && input.baseUrl !== undefined && baseUrl !== row.base_url &&
    input.apiKey === undefined && ciphertext) {
    throw new AiRequestError(
      "Re-enter the API key when you change the address, so it is not sent to a new host by accident.",
    );
  }

  const taskModelsJson = taskModels && Object.keys(taskModels).length
    ? JSON.stringify(taskModels)
    : null;
  const taskModelsUpdate = taskModels === undefined
    ? ""
    : "task_models = excluded.task_models,";

  await runtimeEnv.FEED_DB.prepare(`
    INSERT INTO ai_settings (id, base_url, model, api_key_ciphertext, api_key_hint, extra_instructions, spelling_variant, task_models, updated_at)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (id) DO UPDATE SET
      base_url = excluded.base_url,
      model = excluded.model,
      api_key_ciphertext = excluded.api_key_ciphertext,
      api_key_hint = excluded.api_key_hint,
      extra_instructions = excluded.extra_instructions,
      spelling_variant = excluded.spelling_variant,
      ${taskModelsUpdate}
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    baseUrl,
    model,
    ciphertext,
    hint,
    extraInstructions || null,
    spellingVariant,
    taskModelsJson,
  ).run();
  if (personalWords) {
    await replacePersonalWords(runtimeEnv.FEED_DB, personalWords);
  }
  return getAiSettingsView(runtimeEnv);
}

/** Replace the whole list so remove and add are one visible save. */
export async function replacePersonalWords(
  database: D1Database,
  words: readonly string[],
): Promise<void> {
  await database.batch([
    database.prepare("DELETE FROM spelling_dictionary"),
    ...words.map((word) =>
      database.prepare(
        "INSERT INTO spelling_dictionary (word) VALUES (?)",
      ).bind(word)
    ),
  ]);
}

/**
 * The saved connection with the policy fields the AI adapters need. The
 * transport sees only the address and key from `AiTransport`.
 */
export interface AiConnection extends AiTransport {
  extraInstructions: string;
  model: string;
  taskModels: AiTaskModels;
}

/** Server-only: returns the decrypted key. Never pass the result to a response. */
export async function loadAiConnection(
  runtimeEnv: Env,
): Promise<AiConnection> {
  const row = await rowFromDb(runtimeEnv.FEED_DB);
  if (!row?.api_key_ciphertext) {
    throw new AiUnavailableError(
      "Add your Ollama Cloud API key in Settings → AI assistant first.",
    );
  }
  let apiKey: string;
  try {
    apiKey = await decryptWebhookSecret(
      row.api_key_ciphertext,
      encryptionSecret(runtimeEnv),
    );
  } catch (error) {
    if (error instanceof AiUnavailableError) throw error;
    throw new AiUnavailableError(
      "The saved API key could not be read. Enter it again in Settings → AI assistant.",
    );
  }
  return {
    apiKey,
    baseUrl: row.base_url,
    extraInstructions: row.extra_instructions ?? "",
    model: row.model,
    taskModels: taskModelsFromRow(row.task_models),
  };
}
