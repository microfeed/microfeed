import * as z from "zod";

import {resolveTaskModel} from "@/shared/AiSettings";
import {
  PROOFREADING_MAX_PROPOSALS,
  PROOFREADING_MAX_SOURCE_CHARACTERS,
  extractProofreadingText,
  proofreadingProposalSchema,
  validateProofreadingProposals,
  type ProofreadingProposal,
  type ProofreadingSource,
} from "@/shared/Proofreading";
import {aiCacheFingerprint, cachedAiResult, type AiCacheTarget} from "./cache";
import {chatJson, type AiChatMessage} from "./client";
import {AiRequestError} from "./errors";
import type {AiConnection} from "./settings";

function systemPrompt(extra: string): string {
  return [
    "You are a careful copy editor. You receive one text fragment and reply with a JSON object only.",
    'Shape: {"proposals":[{"category":"grammar"|"usage","original":"text copied exactly once from the fragment","replacement":"the corrected text","reason":"one short sentence"}]}.',
    "Change only mechanical grammar and usage errors: agreement, articles, prepositions, verb tense, and punctuation that changes meaning.",
    "Do not rewrite for style, tone, clarity, or word choice, and do not suggest spelling changes; a separate dictionary checker owns spelling.",
    "Never propose a change to code, a link, a URL, or quoted material.",
    "If a sentence is merely not to your taste, omit it. Return an empty proposals list when nothing is clearly wrong.",
    extra ? `Author preferences: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

/**
 * Long drafts are cut at a safe boundary so one request stays inside the
 * model's context. A cut inside an excluded range moves back to the start of
 * that range, so a partial URL or quotation is never sent for editing.
 */
function boundedSource(source: ProofreadingSource): {
  source: ProofreadingSource;
  truncated: boolean;
} {
  if (source.text.length <= PROOFREADING_MAX_SOURCE_CHARACTERS) {
    return {source, truncated: false};
  }
  let cut = PROOFREADING_MAX_SOURCE_CHARACTERS;
  const lastBreak = source.text.lastIndexOf("\n", cut);
  if (lastBreak > cut / 2) cut = lastBreak;
  for (const range of source.excluded) {
    if (range.start < cut && range.end > cut) cut = range.start;
  }
  return {
    source: {
      excluded: source.excluded.filter((range) => range.end <= cut),
      text: source.text.slice(0, cut),
    },
    truncated: true,
  };
}

export interface ProofreadingResult {
  discarded: number;
  proposals: ProofreadingProposal[];
  truncated: boolean;
}

export interface ProofreadingOptions {
  /** The item the result belongs to, so an unchanged draft can reuse it. */
  cache?: AiCacheTarget;
  fetcher?: typeof fetch;
  /** Fingerprints the author already rejected for this item. */
  rejected?: ReadonlySet<string>;
}

const cachedProofreadingResultSchema = z.object({
  discarded: z.number().int().min(0),
  proposals: z.array(proofreadingProposalSchema).max(PROOFREADING_MAX_PROPOSALS),
  truncated: z.boolean(),
});

function parseCachedProofreadingResult(
  value: unknown,
): ProofreadingResult | null {
  const parsed = cachedProofreadingResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Re-run the shared validation over a result, which removes any proposal the
 * author rejected since it was cached and any cached proposal that is no
 * longer valid for the current source. A cached result is never trusted
 * beyond what the same validator would accept from the model.
 */
function withRejectedProposals(
  result: ProofreadingResult,
  source: ProofreadingSource,
  rejected?: ReadonlySet<string>,
): ProofreadingResult {
  const accepted = validateProofreadingProposals(
    {proposals: result.proposals},
    source,
    rejected ? {rejected} : {},
  );
  return {
    discarded: result.discarded + accepted.discarded,
    proposals: accepted.proposals,
    truncated: result.truncated,
  };
}

/**
 * The model-backed half of proofreading. Spelling stays local; this only asks
 * for grammar and usage proposals and then runs every one through the shared
 * validation boundary against the exact text that was sent.
 */
export async function generateProofreadingProposals(
  connection: AiConnection,
  input: {html: string},
  options: ProofreadingOptions = {},
): Promise<ProofreadingResult> {
  const bounded = boundedSource(extractProofreadingText(input.html));
  if (!bounded.source.text.trim()) {
    throw new AiRequestError("Add some text first.");
  }
  const cacheScope = options.cache
    ? {...options.cache, task: "proofreading" as const}
    : null;
  const model = resolveTaskModel(connection, "proofreading");
  const produce = async (): Promise<ProofreadingResult> => {
    const messages: AiChatMessage[] = [
      {content: systemPrompt(connection.extraInstructions), role: "system"},
      {
        content: `Text fragment:\n"""\n${bounded.source.text}\n"""`,
        role: "user",
      },
    ];
    const raw = await chatJson(connection, {
      messages,
      model,
      temperature: 0.1,
    }, options.fetcher);
    const validated = validateProofreadingProposals(raw, bounded.source);
    return {
      discarded: validated.discarded,
      proposals: validated.proposals,
      truncated: bounded.truncated,
    };
  };
  const result = cacheScope
    ? await cachedAiResult(
      cacheScope,
      aiCacheFingerprint(
        {extraInstructions: connection.extraInstructions, model},
        bounded.source.text,
      ),
      parseCachedProofreadingResult,
      produce,
    )
    : await produce();
  // A rejected suggestion is removed after the cache write, so the cached
  // result stays reusable when the same draft is checked again.
  return withRejectedProposals(result, bounded.source, options.rejected);
}
