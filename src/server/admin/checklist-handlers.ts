import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";
import * as z from "zod";

import {jsonResponse} from "@/server/http";
import {recordPublishOverride} from "@/server/items/checklist";
import {checklistFindingSchema} from "@/shared/PrePublishChecklist";

const publishOverrideSchema = z.object({
  findings: z.array(checklistFindingSchema).min(1).max(50),
  itemId: z.string().regex(/^[A-Za-z0-9_-]{1,11}$/u),
}).refine(
  ({findings}) => findings.some(({severity}) => severity === "block"),
  {message: "An override must suppress at least one blocking finding."},
);

/**
 * Records the author's explicit decision to publish despite blocking
 * findings. This endpoint is not the gate: the editor runs the same rules
 * before the status transition, and this only makes the override auditable.
 *
 * The findings come from the editor rather than being re-derived here because
 * a brand-new item may not exist in D1 until the publish save that follows
 * this request. The caller is the authenticated dashboard, and the record is
 * an audit trail, not a security boundary.
 */
export const recordAdminPublishOverride: APIRoute = async ({request}) => {
  const parsed = publishOverrideSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return jsonResponse({error: "Invalid checklist override."}, {status: 400});
  }
  const result = await recordPublishOverride(env.FEED_DB, parsed.data);
  return jsonResponse({recorded: true, ...result});
};
