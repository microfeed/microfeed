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

export async function generateSeoDescription(
  connection: AiConnection,
  input: {content: string; title: string},
  fetcher: typeof fetch = fetch,
): Promise<AiSeoDescriptionResult> {
  const content = input.content.replace(/\s+/gu, " ").trim()
    .slice(0, AI_SEO_MAX_SOURCE_CHARACTERS);
  const title = input.title.trim().slice(0, AI_MAX_TITLE_CHARACTERS);
  if (!content && !title) {
    throw new AiRequestError("Add a title or some content first.");
  }
  const messages: AiChatMessage[] = [
    {content: systemPrompt(connection.extraInstructions), role: "system"},
    {content: `Title: ${title || "(none)"}\n\nContent:\n${content || "(none)"}`, role: "user"},
  ];
  let best = "";
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const candidate = cleanGeneratedDescription(
      await chat(connection, {
        messages,
        model: resolveTaskModel(connection, "seoDescription"),
        temperature: 0.4,
      }, fetcher),
    );
    const length = characterLength(candidate);
    if (isWithinSeoRange(candidate)) return {description: candidate, length};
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
  // Only an in-range answer is ever returned, so it cannot be saved by accident.
  const description = fitDescription(best);
  if (!isWithinSeoRange(description)) {
    throw new AiUnavailableError(
      `The AI did not produce a ${AI_SEO_MIN_LENGTH}–${AI_SEO_MAX_LENGTH} character description. Try again.`,
    );
  }
  return {description, length: characterLength(description)};
}
