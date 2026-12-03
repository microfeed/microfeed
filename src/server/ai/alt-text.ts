import * as z from "zod";

import {resolveTaskModel} from "@/shared/AiSettings";
import {fitMediaAltText} from "@/shared/MediaAltText";
import {chatJson, type AiChatMessage} from "./client";
import {AiRequestError, AiUnavailableError} from "./errors";
import type {AiConnection} from "./settings";

const answerSchema = z.object({alt_text: z.string()}).loose();

export interface AltTextDraftInput {
  contentType: string;
  imageBytes: ArrayBuffer;
  /** The item's language, so the description matches the surrounding page. */
  language?: string;
}

export interface AltTextDraftOptions {
  fetcher?: typeof fetch;
}

export interface AltTextDraft {
  alt_text: string;
}

function systemPrompt(extra: string, language: string): string {
  return [
    "You describe one image for a screen-reader user, replying with a JSON object only.",
    'Shape: {"alt_text":"one sentence describing what the image shows"}.',
    "Describe only what you can see: the subject, its action, and anything a reader would need to understand it.",
    "Do not begin with \"image of\" or \"picture of\", do not guess at names or intentions, and do not add opinion or interpretation.",
    "Keep it to one short sentence. If the image is purely ornamental, return an empty alt_text.",
    language ? `Write the description in the language tagged ${language}.` : "",
    extra ? `Author preferences: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

/** Base64 without a data URL prefix, which is what the chat service expects. */
function base64Image(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  const chunk = 0x8000;
  let binary = "";
  for (let index = 0; index < view.length; index += chunk) {
    binary += String.fromCharCode(...view.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/**
 * Draft an image description with the task's own model. This is the only AI
 * capability that reads stored bytes: the image is sent inline in the request,
 * never exposed through a URL, and the reply is returned for the author to edit
 * before anything is saved.
 */
export async function draftAltText(
  connection: AiConnection,
  input: AltTextDraftInput,
  options: AltTextDraftOptions = {},
): Promise<AltTextDraft> {
  if (!input.contentType.toLowerCase().startsWith("image/")) {
    throw new AiRequestError("Only an image can be described.");
  }
  if (input.imageBytes.byteLength === 0) {
    throw new AiRequestError("The image file is empty. Upload it again.");
  }
  const model = resolveTaskModel(connection, "altText");
  const messages: AiChatMessage[] = [
    {
      content: systemPrompt(connection.extraInstructions, input.language ?? ""),
      role: "system",
    },
    {
      content: "Describe this image.",
      images: [base64Image(input.imageBytes)],
      role: "user",
    },
  ];
  const raw = await chatJson(connection, {
    messages,
    model,
    temperature: 0.2,
  }, options.fetcher);
  const parsed = answerSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AiUnavailableError(
      "The AI service did not return an image description. Try again.",
    );
  }
  // An empty answer is a usable result, not a failure: the model may judge the
  // image ornamental, and inventing text for it is the outcome this feature
  // exists to avoid. The author decides whether to mark it decorative.
  return {alt_text: fitMediaAltText(parsed.data.alt_text)};
}
