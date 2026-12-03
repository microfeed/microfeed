/**
 * The author asked for something an AI feature cannot use. Handlers surface
 * this as a client error with the message as written.
 */
export class AiRequestError extends Error {}

/**
 * The configured AI service could not answer: no key, unreachable host,
 * rejected key, unknown model, rate limit, timeout, or a malformed answer.
 * Handlers surface this as a bad gateway with the message as written.
 */
export class AiUnavailableError extends Error {}
