import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";

import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {generateSeoDescription} from "@/server/ai/seo-description";
import {
  getAiSettingsView,
  loadAiConnection,
  saveAiSettings,
} from "@/server/ai/settings";
import {jsonResponse} from "@/server/http";
import {ITEM_ID_PATTERN} from "@/shared/StringUtils";

async function respond(action: () => Promise<unknown>): Promise<Response> {
  try {
    return jsonResponse(await action(), {headers: {"cache-control": "no-store"}});
  } catch (error) {
    if (error instanceof AiRequestError) {
      return jsonResponse({error: error.message}, {status: 400});
    }
    if (error instanceof AiUnavailableError) {
      return jsonResponse({error: error.message}, {status: 502});
    }
    throw error;
  }
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AiRequestError("Send a JSON object.");
  }
  return body as Record<string, unknown>;
}

function optionalString(
  body: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new AiRequestError(`\`${key}\` must be text.`);
  }
  return value;
}

function optionalStringList(
  body: Record<string, unknown>,
  key: string,
  label: string,
): string[] | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new AiRequestError(`\`${key}\` must be ${label}.`);
  }
  return value as string[];
}

function optionalTaskModels(
  body: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const value = body["taskModels"];
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AiRequestError(
      "`taskModels` must map a task name to a model name.",
    );
  }
  return value as Record<string, unknown>;
}

export const getAdminAiSettings: APIRoute = async () =>
  respond(() => getAiSettingsView(env));

export const updateAdminAiSettings: APIRoute = async ({request}) =>
  respond(async () => {
    const body = await jsonBody(request);
    const allowed = new Set([
      "apiKey",
      "baseUrl",
      "disabledTasks",
      "extraInstructions",
      "model",
      "personalWords",
      "spellingVariant",
      "taskModels",
    ]);
    if (Object.keys(body).some((key) => !allowed.has(key))) {
      throw new AiRequestError("Unknown AI setting.");
    }
    return saveAiSettings(env, {
      apiKey: optionalString(body, "apiKey"),
      baseUrl: optionalString(body, "baseUrl"),
      disabledTasks: optionalStringList(body, "disabledTasks", "a list of task names"),
      extraInstructions: optionalString(body, "extraInstructions"),
      model: optionalString(body, "model"),
      personalWords: optionalStringList(body, "personalWords", "a list of words"),
      spellingVariant: optionalString(body, "spellingVariant"),
      taskModels: optionalTaskModels(body),
    });
  });

export const generateAdminSeoDescription: APIRoute = async ({request}) =>
  respond(async () => {
    const body = await jsonBody(request);
    const itemId = optionalString(body, "itemId");
    if (itemId !== undefined && !ITEM_ID_PATTERN.test(itemId)) {
      throw new AiRequestError("Invalid item id.");
    }
    return generateSeoDescription(await loadAiConnection(env, "seoDescription"), {
      content: optionalString(body, "content") ?? "",
      title: optionalString(body, "title") ?? "",
    }, itemId ? {cache: {database: env.FEED_DB, itemId}} : {});
  });
