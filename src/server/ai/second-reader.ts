import * as z from "zod";

import {resolveTaskModel} from "@/shared/AiSettings";
import {
  SECOND_READER_MAX_QUESTIONS,
  boundSecondReaderDraft,
  extractSecondReaderDraft,
  secondReaderModelQuestionSchema,
  validateSecondReaderQuestions,
  type SecondReaderDraft,
  type SecondReaderQuestion,
} from "@/shared/SecondReader";
import {
  aiCacheFingerprint,
  cachedAiResult,
  hashCacheKey,
  type AiCacheTarget,
} from "./cache";
import {chatJson, type AiChatMessage} from "./client";
import {AiRequestError} from "./errors";
import type {AiConnection} from "./settings";

function systemPrompt(extra: string): string {
  return [
    "You are a second reader for an author who intends to remain the author.",
    "You receive a draft numbered by paragraph and reply with a JSON object only.",
    'Shape: {"questions":[{"kind":"unsupported-claim"|"undefined-term"|"repetition"|"structural-gap","paragraph":1,"question":"one interrogative sentence ending with ?"}]}.',
    "Ask only about a claim that needs support, a term introduced and never defined, a paragraph that repeats an earlier one, or a structure that promises something it does not deliver.",
    "Never suggest wording, corrections, or replacement text, and never answer your own question.",
    `Ask at most ${SECOND_READER_MAX_QUESTIONS} questions. Prefer silence over a weak question.`,
    "Do not ask about code, links, URLs, or quoted material.",
    "Return an empty questions list when the draft raises nothing worth asking.",
    extra ? `Author preferences: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

function draftMessage(draft: SecondReaderDraft): string {
  const numbered = draft.paragraphs
    .map((paragraph) => `Paragraph ${paragraph.index}: ${paragraph.text}`)
    .join("\n\n");
  return `Draft, numbered by paragraph:\n"""\n${numbered}\n"""`;
}

// The excerpt is re-derived from the draft by `withValidatedQuestions`, so its
// length is bounded by the shared extractor rather than re-declared here.
const cachedSecondReaderQuestionSchema = secondReaderModelQuestionSchema.extend({
  excerpt: z.string().min(1),
});

const cachedSecondReaderResultSchema = z.object({
  discarded: z.number().int().min(0),
  questions: z.array(cachedSecondReaderQuestionSchema)
    .max(SECOND_READER_MAX_QUESTIONS),
  truncated: z.boolean(),
}).strict();

type CachedSecondReaderResult = z.infer<typeof cachedSecondReaderResultSchema>;

function parseCachedSecondReaderResult(
  value: unknown,
): CachedSecondReaderResult | null {
  const parsed = cachedSecondReaderResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * Re-run the shared question validation over a result, which drops any cached
 * answer that the current text could not support. A cached result is never
 * trusted beyond what the validator would accept from the model itself.
 */
function withValidatedQuestions(
  result: CachedSecondReaderResult,
  draft: SecondReaderDraft,
): CachedSecondReaderResult {
  const accepted = validateSecondReaderQuestions(
    {
      questions: result.questions.map(({kind, paragraph, question}) => ({
        kind,
        paragraph,
        question,
      })),
    },
    draft,
  );
  return {
    discarded: result.discarded + accepted.discarded,
    questions: accepted.questions,
    truncated: result.truncated,
  };
}

export interface SecondReaderResult {
  discarded: number;
  draftHash: string;
  questions: SecondReaderQuestion[];
  truncated: boolean;
}

export interface SecondReaderOptions {
  /** The item the result belongs to, so an unchanged draft can reuse it. */
  cache?: AiCacheTarget;
  fetcher?: typeof fetch;
}

/**
 * Ask the model for questions about a draft. Every question is validated
 * against the exact numbered paragraphs that were sent: the result can report
 * what is worth asking about, but there is no field in which it could rewrite
 * a sentence.
 */
export async function generateSecondReaderQuestions(
  connection: AiConnection,
  input: {html: string},
  options: SecondReaderOptions = {},
): Promise<SecondReaderResult> {
  const full = extractSecondReaderDraft(input.html);
  if (!full.text.trim()) {
    throw new AiRequestError("Add some text first.");
  }
  // The full draft gives the result its identity; the bounded draft is what
  // one request can carry. The digest covers the whole readable draft, not the
  // bounded part, so an edit past what the model saw still makes it new.
  const draftHash = await hashCacheKey(JSON.stringify({text: full.text}));
  const bounded = boundSecondReaderDraft(full);
  const cacheScope = options.cache
    ? {...options.cache, task: "secondReader" as const}
    : null;
  const model = resolveTaskModel(connection, "secondReader");
  const produce = async (): Promise<CachedSecondReaderResult> => {
    const messages: AiChatMessage[] = [
      {content: systemPrompt(connection.extraInstructions), role: "system"},
      {
        content: [
          draftMessage(bounded.draft),
          bounded.truncated
            ? "(The draft continues beyond what is shown.)"
            : "",
        ].filter(Boolean).join("\n\n"),
        role: "user",
      },
    ];
    const raw = await chatJson(connection, {
      messages,
      model,
      temperature: 0.1,
    }, options.fetcher);
    const validated = validateSecondReaderQuestions(raw, bounded.draft);
    return {
      discarded: validated.discarded,
      questions: validated.questions,
      truncated: bounded.truncated,
    };
  };
  const result = cacheScope
    ? await cachedAiResult(
      cacheScope,
      aiCacheFingerprint(
        {extraInstructions: connection.extraInstructions, model},
        full.text,
      ),
      parseCachedSecondReaderResult,
      produce,
    )
    : await produce();
  return {
    ...withValidatedQuestions(result, bounded.draft),
    draftHash,
  };
}
