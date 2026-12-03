import {resolveTaskModel} from "@/shared/AiSettings";
import {
  PROOFREADING_MAX_SOURCE_CHARACTERS,
  extractProofreadingText,
  validateProofreadingProposals,
  type ProofreadingProposal,
  type ProofreadingSource,
} from "@/shared/Proofreading";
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
  fetcher?: typeof fetch;
  /** Fingerprints the author already rejected for this item. */
  rejected?: ReadonlySet<string>;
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
  const messages: AiChatMessage[] = [
    {content: systemPrompt(connection.extraInstructions), role: "system"},
    {
      content: `Text fragment:\n"""\n${bounded.source.text}\n"""`,
      role: "user",
    },
  ];
  const raw = await chatJson(connection, {
    messages,
    model: resolveTaskModel(connection, "proofreading"),
    temperature: 0.1,
  }, options.fetcher);
  const validated = validateProofreadingProposals(raw, bounded.source, {
    ...(options.rejected ? {rejected: options.rejected} : {}),
  });
  return {
    discarded: validated.discarded,
    proposals: validated.proposals,
    truncated: bounded.truncated,
  };
}
