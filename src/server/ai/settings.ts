import {decryptWebhookSecret, encryptWebhookSecret} from "@/server/webhooks/crypto";
import {
  AI_DEFAULT_BASE_URL,
  AI_DEFAULT_MODEL,
  AI_MAX_API_KEY_LENGTH,
  AI_MAX_EXTRA_INSTRUCTIONS,
  AI_API_KEY_UNREADABLE_REASON,
  AI_TASKS,
  type AiSettingsInput,
  type AiSettingsView,
  type AiSpellingVariant,
  type AiTask,
  type AiTaskModels,
  type AiTaskState,
  describeAiTaskState,
  isAiTask,
  isSpellingVariant,
  isValidModelName,
  normalizeDisabledTasks,
  normalizeModelName,
  normalizePersonalWords,
  normalizeTaskModels,
  resolveTaskModel,
} from "@/shared/AiSettings";
import {getHouseStyle} from "@/server/style/settings";
import {budgetFromRow, consumeAiRequest} from "./budget";
import type {AiTransport} from "./client";
import {AiRequestError, AiUnavailableError} from "./errors";

interface AiRow extends Record<string, unknown> {
  api_key_ciphertext: string | null;
  api_key_hint: string | null;
  base_url: string;
  budget_count: number | null;
  budget_day: string | null;
  disabled_tasks: string | null;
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
/** Parse a stored JSON value, or null when it is absent or unreadable. */
function storedJson(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // A partially written or hand-edited value is ignored, not repaired.
    return null;
  }
}

function taskModelsFromRow(raw: unknown): AiTaskModels {
  const parsed = storedJson(raw);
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

/**
 * A stored toggle list is trusted only as far as it could have passed
 * `normalizeDisabledTasks`. A malformed value, or an unknown task, is ignored
 * so the author keeps a capability rather than silently losing one.
 */
function disabledTasksFromRow(raw: unknown): AiTask[] {
  const parsed = storedJson(raw);
  // A list is honored only when every entry is a known task, exactly as a
  // save would have required. A partially valid list is treated as corrupt
  // rather than silently switching off some of the tasks it names.
  if (!Array.isArray(parsed) || parsed.some((task) => !isAiTask(task))) {
    return [];
  }
  return AI_TASKS.filter((task) => parsed.includes(task));
}

/** The row-derived values every task's state and budget share. */
interface AiConfig {
  apiKeyConfigured: boolean;
  apiKeyReadable: boolean;
  disabled: Set<AiTask>;
  encryptionAvailable: boolean;
  model: string;
  taskModels: AiTaskModels;
}

function configFromRow(
  row: AiRow | null,
  runtimeEnv: Env,
  apiKeyReadable: boolean,
): AiConfig {
  return {
    apiKeyConfigured: Boolean(row?.api_key_ciphertext),
    apiKeyReadable,
    disabled: new Set(disabledTasksFromRow(row?.disabled_tasks)),
    encryptionAvailable: Boolean(runtimeEnv.BETTER_AUTH_SECRET?.trim()),
    model: row?.model ?? AI_DEFAULT_MODEL,
    taskModels: taskModelsFromRow(row?.task_models),
  };
}

/** The one place a task's state is built, shared by the view and the gateway. */
function taskState(config: AiConfig, task: AiTask): AiTaskState {
  return describeAiTaskState({
    apiKeyConfigured: config.apiKeyConfigured,
    apiKeyReadable: config.apiKeyReadable,
    enabled: !config.disabled.has(task),
    encryptionAvailable: config.encryptionAvailable,
    model: resolveTaskModel(config, task),
    task,
  });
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
  const [row, personalWords, houseStyle] = await Promise.all([
    rowFromDb(database),
    listPersonalWords(database),
    getHouseStyle(database),
  ]);
  return {
    personalWords,
    // The proofreading dictionary and the house-style check share one
    // user-facing spelling variant. An existing AI settings row is
    // authoritative; without one, the house-style choice is the fallback.
    spellingVariant: isSpellingVariant(row?.spelling_variant)
      ? row.spelling_variant
      : houseStyle.spellingVariant ?? "us",
  };
}

/**
 * Read the saved key so an unreadable ciphertext is reported as an unusable
 * configuration, not discovered on first use. The value never leaves the
 * server and is discarded once readability is known.
 */
async function readSavedApiKey(
  row: AiRow | null,
  runtimeEnv: Env,
): Promise<string | null> {
  const ciphertext = row?.api_key_ciphertext;
  if (!ciphertext || !runtimeEnv.BETTER_AUTH_SECRET?.trim()) return null;
  try {
    return await decryptWebhookSecret(ciphertext, encryptionSecret(runtimeEnv));
  } catch {
    // A rotated or missing secret makes the saved key unreadable; the task
    // state reports that reason, so the error is not swallowed silently.
    return null;
  }
}

export async function getAiSettingsView(
  runtimeEnv: Env,
): Promise<AiSettingsView> {
  const [row, personalWords, houseStyle] = await Promise.all([
    rowFromDb(runtimeEnv.FEED_DB),
    listPersonalWords(runtimeEnv.FEED_DB),
    getHouseStyle(runtimeEnv.FEED_DB),
  ]);
  const apiKey = await readSavedApiKey(row, runtimeEnv);
  const config = configFromRow(row, runtimeEnv, apiKey !== null);
  return {
    apiKeyConfigured: config.apiKeyConfigured,
    apiKeyHint: config.apiKeyConfigured ? row?.api_key_hint ?? null : null,
    baseUrl: row?.base_url ?? AI_DEFAULT_BASE_URL,
    budget: budgetFromRow(row),
    encryptionAvailable: config.encryptionAvailable,
    extraInstructions: row?.extra_instructions ?? "",
    model: config.model,
    personalWords,
    spellingVariant: isSpellingVariant(row?.spelling_variant)
      ? row.spelling_variant
      : houseStyle.spellingVariant ?? "us",
    taskAvailability: AI_TASKS.map((task) => taskState(config, task)),
    taskModels: config.taskModels,
  };
}

/**
 * One task's state for a surface that shows its own action, such as the image
 * description field. The settings page uses the whole view; a feature only
 * needs to know whether its button can do anything and, if not, why.
 */
export async function getAiTaskState(
  runtimeEnv: Env,
  task: AiTask,
): Promise<AiTaskState> {
  const view = await getAiSettingsView(runtimeEnv);
  const state = view.taskAvailability.find((entry) => entry.task === task);
  if (!state) {
    throw new Error(`Unknown AI task “${task}”.`);
  }
  return state;
}

export async function saveAiSettings(
  runtimeEnv: Env,
  input: AiSettingsInput,
): Promise<AiSettingsView> {
  const row = await rowFromDb(runtimeEnv.FEED_DB);
  const houseStyle = await getHouseStyle(runtimeEnv.FEED_DB);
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
  const requestedDisabledTasks = input.disabledTasks;
  const disabledTasks = requestedDisabledTasks === undefined
    ? undefined
    : validated(() => normalizeDisabledTasks(requestedDisabledTasks));
  const extraInstructions = (input.extraInstructions ??
    row?.extra_instructions ?? "").trim();
  if (Array.from(extraInstructions).length > AI_MAX_EXTRA_INSTRUCTIONS) {
    throw new AiRequestError(
      `Extra instructions can be up to ${AI_MAX_EXTRA_INSTRUCTIONS} characters.`,
    );
  }
  const spellingVariant = input.spellingVariant ??
    row?.spelling_variant ??
    houseStyle.spellingVariant ??
    "us";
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
  const disabledTasksJson = disabledTasks && disabledTasks.length
    ? JSON.stringify(disabledTasks)
    : null;
  const disabledTasksUpdate = disabledTasks === undefined
    ? ""
    : "disabled_tasks = excluded.disabled_tasks,";

  await runtimeEnv.FEED_DB.prepare(`
    INSERT INTO ai_settings (id, base_url, model, api_key_ciphertext, api_key_hint, extra_instructions, spelling_variant, task_models, disabled_tasks, updated_at)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (id) DO UPDATE SET
      base_url = excluded.base_url,
      model = excluded.model,
      api_key_ciphertext = excluded.api_key_ciphertext,
      api_key_hint = excluded.api_key_hint,
      extra_instructions = excluded.extra_instructions,
      spelling_variant = excluded.spelling_variant,
      ${taskModelsUpdate}
      ${disabledTasksUpdate}
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    baseUrl,
    model,
    ciphertext,
    hint,
    extraInstructions || null,
    spellingVariant,
    taskModelsJson,
    disabledTasksJson,
  ).run();
  if (personalWords) {
    await replacePersonalWords(runtimeEnv.FEED_DB, personalWords);
  }
  // Keep the house-style spelling convention in step when the author changes
  // the proofreading variant, but do not switch on a convention they have not
  // chosen (an unset house_style value stays null).
  if (input.spellingVariant !== undefined &&
      houseStyle.spellingVariant !== null) {
    await runtimeEnv.FEED_DB.prepare(
      "UPDATE house_style SET spelling_variant = ? WHERE id = 1",
    ).bind(spellingVariant).run();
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

/**
 * Server-only: returns the decrypted key. Never pass the result to a response.
 * A task is named so the connection can refuse a capability that is switched
 * off before any prompt or draft is built.
 */
export async function loadAiConnection(
  runtimeEnv: Env,
  task: AiTask,
): Promise<AiConnection> {
  const row = await rowFromDb(runtimeEnv.FEED_DB);
  const apiKey = await readSavedApiKey(row, runtimeEnv);
  const config = configFromRow(row, runtimeEnv, apiKey !== null);
  const state = taskState(config, task);
  if (state.status !== "ready" || !apiKey || !row) {
    // `ready` implies a readable key; the second guard narrows the type.
    throw new AiUnavailableError(
      state.status === "ready" ? AI_API_KEY_UNREADABLE_REASON : state.reason,
    );
  }
  return {
    apiKey,
    baseUrl: row.base_url,
    consumeRequest: async () => {
      await consumeAiRequest(runtimeEnv.FEED_DB);
    },
    extraInstructions: row.extra_instructions ?? "",
    model: row.model,
    taskModels: config.taskModels,
  };
}
