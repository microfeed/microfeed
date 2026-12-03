import {AiUnavailableError} from "./errors";

/** The longest one model request may take before it is reported as a timeout. */
const REQUEST_TIMEOUT_MS = 25_000;

export type AiChatRole = "assistant" | "system" | "user";

export interface AiChatMessage {
  content: string;
  /**
   * Base64 image bytes for a vision request. The service reads them from the
   * message itself, so the image never needs a public URL or a second request.
   */
  images?: string[];
  role: AiChatRole;
}

/**
 * The parts of the saved connection a request needs. The decrypted key stays
 * on the server; callers never put this value in a response.
 */
export interface AiTransport {
  apiKey: string;
  baseUrl: string;
  /**
   * Count the request against the day's budget before it is sent. Throwing
   * from here refuses the request, so the caller never reaches the network.
   */
  consumeRequest: () => Promise<void>;
}

export interface AiChatOptions {
  messages: AiChatMessage[];
  /** Chosen by the caller, so per-task routing stays out of the transport. */
  model: string;
  temperature?: number;
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    // The saved address is validated before it gets here; never echo it raw.
    return "the AI service";
  }
}

function errorDetail(error: unknown): {message: string; timeout: boolean} {
  if (typeof error !== "object" || error === null) {
    return {message: "unknown error", timeout: false};
  }
  const name = "name" in error ? String(error.name) : "";
  const message = "message" in error && typeof error.message === "string" && error.message
    ? error.message
    : "unknown error";
  return {message, timeout: name === "TimeoutError" || name === "AbortError"};
}

interface TransportFailure {
  host: string;
  reason: string;
  timeout: boolean;
}

function transportFailure(error: unknown, transport: AiTransport): TransportFailure {
  const detail = errorDetail(error);
  return {
    host: hostOf(transport.baseUrl),
    reason: detail.timeout ? timeoutReason() : detail.message,
    timeout: detail.timeout,
  };
}

function serviceErrorMessage(status: number): string {
  if (status === 401 || status === 403) {
    return "The AI service rejected the API key. Update it in Settings → AI assistant.";
  }
  if (status === 404) {
    return "The AI service does not know that model. Check the model name in Settings → AI assistant.";
  }
  if (status === 429) {
    return "The AI service is rate limiting requests. Try again shortly.";
  }
  return `The AI service returned an error (${status}).`;
}

function timeoutReason(): string {
  return `no answer within ${REQUEST_TIMEOUT_MS / 1000} seconds`;
}

function unreachableMessage(host: string, reason: string): string {
  return `Could not reach ${host} (${reason}). Check the address in Settings → AI assistant.`;
}

async function postChat(
  transport: AiTransport,
  options: AiChatOptions,
  fetcher: typeof fetch,
  format?: "json",
): Promise<Response> {
  const body: Record<string, unknown> = {
    messages: options.messages,
    model: options.model,
    stream: false,
  };
  if (options.temperature !== undefined) {
    body.options = {temperature: options.temperature};
  }
  if (format) body.format = format;
  const payload = JSON.stringify(body);

  // Counted before the call, so a request that fails or times out still
  // consumes the budget it was meant to protect. A refusal here is a hard
  // stop: the key is never attached to a request the budget did not allow.
  await transport.consumeRequest();

  let response: Response;
  try {
    response = await fetcher(`${transport.baseUrl}/api/chat`, {
      body: payload,
      headers: {
        authorization: `Bearer ${transport.apiKey}`,
        "content-type": "application/json",
      },
      method: "POST",
      // Workers does not support "error"; refuse redirects below so the key never follows one.
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const failure = transportFailure(error, transport);
    // Log only the address and the transport reason: never the prompt or draft.
    console.error("AI request failed", transport.baseUrl, failure.reason);
    throw new AiUnavailableError(unreachableMessage(failure.host, failure.reason));
  }
  if (response.status === 0 || response.type === "opaqueredirect" ||
      (response.status >= 300 && response.status < 400)) {
    throw new AiUnavailableError(
      "The AI service redirected the request. Use its final address in Settings → AI assistant.",
    );
  }
  if (!response.ok) {
    throw new AiUnavailableError(serviceErrorMessage(response.status));
  }
  return response;
}

function answerContent(data: unknown): unknown {
  if (typeof data !== "object" || data === null || !("message" in data)) {
    return undefined;
  }
  const message = data.message;
  if (typeof message !== "object" || message === null || !("content" in message)) {
    return undefined;
  }
  return message.content;
}

async function readAnswer(response: Response, transport: AiTransport): Promise<string> {
  let text: string;
  try {
    // Read the body explicitly so a timeout or dropped connection while it
    // arrives is reported as a transport failure, not as an empty answer.
    text = await response.text();
  } catch (error) {
    const failure = transportFailure(error, transport);
    // Log only the address and the transport reason: never the body.
    console.error("AI response failed", transport.baseUrl, failure.reason);
    throw new AiUnavailableError(
      failure.timeout
        ? unreachableMessage(failure.host, failure.reason)
        : `The AI service stopped answering (${failure.reason}). Try again.`,
    );
  }
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // A body that is not JSON is reported as an empty answer below, so the
    // body itself is never surfaced in a message.
    data = null;
  }
  const content = answerContent(data);
  if (typeof content !== "string" || !content.trim()) {
    throw new AiUnavailableError("The AI service returned an empty answer. Try again.");
  }
  return content;
}

/**
 * Send one chat request to the configured AI service and return its text.
 * This is the only place a model request is made in the admin.
 */
export async function chat(
  transport: AiTransport,
  options: AiChatOptions,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  return readAnswer(await postChat(transport, options, fetcher), transport);
}

/**
 * Send one chat request that asks for a JSON object and return it parsed.
 * The service's `format` hint may be ignored by the configured provider, so
 * callers must also ask for JSON in their messages. Only an object is accepted;
 * the caller owns validating its fields.
 */
export async function chatJson(
  transport: AiTransport,
  options: AiChatOptions,
  fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const content = await readAnswer(
    await postChat(transport, options, fetcher, "json"),
    transport,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new AiUnavailableError(
      "The AI service returned an answer that was not valid JSON. Try again.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AiUnavailableError(
      "The AI service did not return a JSON object. Try again.",
    );
  }
  return parsed as Record<string, unknown>;
}
