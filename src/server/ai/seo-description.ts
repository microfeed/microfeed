import * as z from "zod";

import {
  AI_MAX_TITLE_CHARACTERS,
  AI_SEO_MAX_LENGTH,
  AI_SEO_MAX_SOURCE_CHARACTERS,
  AI_SEO_MIN_LENGTH,
  AI_SEO_TARGET_LENGTH,
  type AiSeoDescriptionResult,
  characterLength,
  cleanGeneratedDescription,
  fitDescription,
  isWithinSeoRange,
  resolveTaskModel,
} from "@/shared/AiSettings";
import {aiCacheFingerprint, cachedAiResult, type AiCacheTarget} from "./cache";
import {chat, type AiChatMessage} from "./client";
import {AiRequestError, AiUnavailableError} from "./errors";
import type {AiConnection} from "./settings";

const MAX_ATTEMPTS = 3;

function systemPrompt(extra: string): string {
  return [
    `You write SEO meta descriptions. Reply with exactly one description of ${AI_SEO_MIN_LENGTH} to ${AI_SEO_MAX_LENGTH} characters, counting spaces.`,
    "Summarize what the content is about in plain, natural prose in the content's own language.",
    "No quotation marks, no hashtags, no emojis, no labels, no explanation, and no markdown. Do not invent facts.",
    extra ? `Author preferences: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

export interface SeoDescriptionOptions {
  /** The item the result belongs to, so an unchanged draft can reuse it. */
  cache?: AiCacheTarget;
  fetcher?: typeof fetch;
}

const cachedSeoDescriptionSchema = z.object({
  description: z.string(),
  length: z.number().int().min(0),
});

function parseCachedSeoDescription(
  value: unknown,
): AiSeoDescriptionResult | null {
  const parsed = cachedSeoDescriptionSchema.safeParse(value);
  if (!parsed.success) return null;
  const {description, length} = parsed.data;
  // A stored answer that no longer satisfies the current contract is a miss,
  // exactly as if the row were absent.
  if (characterLength(description) !== length || !isWithinSeoRange(description)) {
    return null;
  }
  return {description, length};
}

export async function generateSeoDescription(
  connection: AiConnection,
  input: {content: string; title: string},
  options: SeoDescriptionOptions = {},
): Promise<AiSeoDescriptionResult> {
  const content = input.content.replace(/\s+/gu, " ").trim()
    .slice(0, AI_SEO_MAX_SOURCE_CHARACTERS);
  const title = input.title.trim().slice(0, AI_MAX_TITLE_CHARACTERS);
  if (!content && !title) {
    throw new AiRequestError("Add a title or some content first.");
  }
  const cacheScope = options.cache
    ? {...options.cache, task: "seoDescription" as const}
    : null;
  const model = resolveTaskModel(connection, "seoDescription");
  const produce = async (): Promise<AiSeoDescriptionResult> => {
    const messages: AiChatMessage[] = [
      {content: systemPrompt(connection.extraInstructions), role: "system"},
      {content: `Title: ${title || "(none)"}\n\nContent:\n${content || "(none)"}`, role: "user"},
    ];
    let best = "";
    let result: AiSeoDescriptionResult | null = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const candidate = cleanGeneratedDescription(
        await chat(connection, {
          messages,
          model,
          temperature: 0.4,
        }, options.fetcher ?? fetch),
      );
      const length = characterLength(candidate);
      if (isWithinSeoRange(candidate)) {
        result = {description: candidate, length};
        break;
      }
      if (!best || Math.abs(length - AI_SEO_TARGET_LENGTH) <
          Math.abs(characterLength(best) - AI_SEO_TARGET_LENGTH)) {
        best = candidate;
      }
      messages.push(
        {content: candidate, role: "assistant"},
        {
          content: `That was ${length} characters. Rewrite it so it is between ${AI_SEO_MIN_LENGTH} and ${AI_SEO_MAX_LENGTH} characters. Reply with the description only.`,
          role: "user",
        },
      );
    }
    if (!result) {
      // Only an in-range answer is ever returned, so it cannot be saved by accident.
      const description = fitDescription(best);
      if (!isWithinSeoRange(description)) {
        throw new AiUnavailableError(
          `The AI did not produce a ${AI_SEO_MIN_LENGTH}–${AI_SEO_MAX_LENGTH} character description. Try again.`,
        );
      }
      result = {description, length: characterLength(description)};
    }
    return result;
  };
  return cacheScope
    ? await cachedAiResult(
      cacheScope,
      aiCacheFingerprint(
        {extraInstructions: connection.extraInstructions, model},
        title,
        content,
      ),
      parseCachedSeoDescription,
      produce,
    )
    : await produce();
}
