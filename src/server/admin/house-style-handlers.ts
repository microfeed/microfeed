import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {jsonResponse} from "@/server/http";
import {
  getHouseStyle,
  recordStyleException,
  saveHouseStyle,
} from "@/server/style/settings";
import {
  HOUSE_STYLE_CONVENTIONS,
  HOUSE_STYLE_RULE_IDS,
  HouseStyleValidationError,
  type HouseStyleInput,
} from "@/shared/HouseStyle";
import {STYLE_EXCEPTION_KEY_CHARACTERS} from "@/shared/ChecklistFindings";
import {ITEM_ID_PATTERN} from "@/shared/StringUtils";

/**
 * House style is deterministic configuration, not an AI task. These endpoints
 * are admin-authenticated by the dashboard middleware and never cache, so a
 * saved convention is what the next checklist run reads.
 */

function requestError(message: string): Response {
  return jsonResponse({error: message}, {status: 400});
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Send a JSON object.");
  }
  return body as Record<string, unknown>;
}

const styleExceptionSchema = z.object({
  context: z.string().min(1).max(200),
  field: z.enum(["description", "title"]),
  itemId: z.string().regex(ITEM_ID_PATTERN),
  original: z.string().min(1).max(STYLE_EXCEPTION_KEY_CHARACTERS),
  rule: z.enum(HOUSE_STYLE_RULE_IDS),
}).strict();

export const getAdminHouseStyle: APIRoute = async () =>
  jsonResponse(await getHouseStyle(env.FEED_DB), {
    headers: {"cache-control": "no-store"},
  });

export const updateAdminHouseStyle: APIRoute = async ({request}) => {
  let body: Record<string, unknown>;
  try {
    body = await jsonBody(request);
  } catch (error) {
    return requestError(error instanceof Error ? error.message : "Invalid body.");
  }
  if (Object.keys(body).some((key) =>
    !(HOUSE_STYLE_CONVENTIONS as readonly string[]).includes(key)
  )) {
    return requestError("Unknown house style setting.");
  }
  try {
    return jsonResponse(
      await saveHouseStyle(env.FEED_DB, body as HouseStyleInput),
      {headers: {"cache-control": "no-store"}},
    );
  } catch (error) {
    if (error instanceof HouseStyleValidationError) {
      return requestError(error.message);
    }
    // A storage failure is not the author's mistake; let it surface as a
    // server error instead of telling them to change a valid setting.
    throw error;
  }
};

export const recordAdminStyleException: APIRoute = async ({request}) => {
  const parsed = styleExceptionSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid style exception.");
  }
  const {context, field, itemId, original, rule} = parsed.data;
  await recordStyleException(env.FEED_DB, itemId, {
    context,
    field,
    original,
    rule,
  });
  return jsonResponse({recorded: true}, {
    headers: {"cache-control": "no-store"},
  });
};
