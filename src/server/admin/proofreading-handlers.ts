import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {generateProofreadingProposals} from "@/server/ai/proofread";
import {AiRequestError, AiUnavailableError} from "@/server/ai/errors";
import {loadAiConnection} from "@/server/ai/settings";
import {jsonResponse} from "@/server/http";
import {
  listRejectionFingerprints,
  recordRejection,
} from "@/server/proofreading/rejections";
import {proofreadingProposalSchema} from "@/shared/Proofreading";

/** Item ids are generated short UUIDs; this is the same shape the checklist uses. */
const ITEM_ID_PATTERN = /^[A-Za-z0-9_-]{1,11}$/u;

const proofreadRequestSchema = z.object({
  html: z.string().min(1).max(200_000),
  itemId: z.string().regex(ITEM_ID_PATTERN),
}).strict();

const rejectionRequestSchema = z.object({
  itemId: z.string().regex(ITEM_ID_PATTERN),
  proposal: proofreadingProposalSchema,
}).strict();

function requestError(message: string, status = 400): Response {
  return jsonResponse({error: message}, {status});
}

/**
 * Grammar and usage only. Spelling and typos are checked in the browser, so
 * this endpoint sends the current paragraph or body to the model and returns
 * only proposals that survived the shared exactly-once validation.
 */
export const generateAdminProofreading: APIRoute = async ({request}) => {
  const parsed = proofreadRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid proofreading request.");
  }
  const {html, itemId} = parsed.data;
  try {
    const [connection, rejected] = await Promise.all([
      loadAiConnection(env),
      listRejectionFingerprints(env.FEED_DB, itemId),
    ]);
    const result = await generateProofreadingProposals(
      connection,
      {html},
      {rejected: new Set(rejected)},
    );
    return jsonResponse(result, {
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

/** Remember one rejected suggestion so it is not offered again for this item. */
export const recordAdminProofreadingRejection: APIRoute = async ({
  request,
}) => {
  const parsed = rejectionRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return requestError("Invalid proofreading rejection.");
  }
  await recordRejection(
    env.FEED_DB,
    parsed.data.itemId,
    parsed.data.proposal,
  );
  return jsonResponse({recorded: true}, {
    headers: {"cache-control": "no-store"},
  });
};
