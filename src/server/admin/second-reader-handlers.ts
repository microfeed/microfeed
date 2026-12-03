import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {generateSecondReaderQuestions} from "@/server/ai/second-reader";
import {loadAiConnection} from "@/server/ai/settings";
import {jsonResponse} from "@/server/http";
import {
  listDismissedQuestionFingerprints,
  recordDismissedQuestion,
} from "@/server/second-reader/dismissals";
import {
  SECOND_READER_DRAFT_HASH_PATTERN,
  applyQuestionDismissals,
  secondReaderModelQuestionSchema,
} from "@/shared/SecondReader";
import {ITEM_ID_PATTERN} from "@/shared/StringUtils";

const secondReaderRequestSchema = z.object({
  html: z.string().min(1).max(200_000),
  itemId: z.string().regex(ITEM_ID_PATTERN),
}).strict();

const dismissalRequestSchema = z.object({
  draftHash: z.string().regex(SECOND_READER_DRAFT_HASH_PATTERN),
  itemId: z.string().regex(ITEM_ID_PATTERN),
  question: secondReaderModelQuestionSchema,
}).strict();

function requestError(message: string, status = 400): Response {
  return jsonResponse({error: message}, {status});
}

/**
 * Read one draft and return questions about it. The response carries a
 * paragraph anchor and interrogative text per question, never a replacement,
 * and it is scoped to the exact draft hash so the editor can tell when an
 * answer no longer belongs to the text on screen.
 */
export const generateAdminSecondReader: APIRoute = async ({request}) => {
  const parsed = secondReaderRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid second reader request.");
  }
  const {html, itemId} = parsed.data;
  try {
    const connection = await loadAiConnection(env, "secondReader");
    const result = await generateSecondReaderQuestions(
      connection,
      {html},
      {cache: {database: env.FEED_DB, itemId}},
    );
    // Dismissals belong to the table and the draft hash, so they are applied
    // after the result is produced and never affect what the model was asked.
    const dismissed = new Set(
      await listDismissedQuestionFingerprints(
        env.FEED_DB,
        itemId,
        result.draftHash,
      ),
    );
    return jsonResponse({
      ...result,
      ...applyQuestionDismissals(result.questions, dismissed),
    }, {
      headers: {"cache-control": "no-store"},
    });
  } catch (error) {
    if (error instanceof AiRequestError) return requestError(error.message);
    if (error instanceof AiUnavailableError) {
      return requestError(error.message, 502);
    }
    throw error;
  }
};

/**
 * Remember one dismissed question for the draft it was asked about. The draft
 * hash comes from the response that produced the question, so the dismissal
 * can never suppress the same observation in a different version of the draft.
 */
export const dismissAdminSecondReaderQuestion: APIRoute = async ({
  request,
}) => {
  const parsed = dismissalRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid second reader dismissal.");
  }
  const {draftHash, itemId, question} = parsed.data;
  await recordDismissedQuestion(env.FEED_DB, itemId, draftHash, question);
  return jsonResponse({recorded: true}, {
    headers: {"cache-control": "no-store"},
  });
};
