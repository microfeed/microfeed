import type {MiddlewareHandler} from "astro";

/**
 * Astro resolves `astro:middleware` as a virtual module only inside its own
 * build and dev pipeline. Worker tests import `src/middleware.ts` directly, so
 * this test double provides the same passthrough that `defineMiddleware`
 * performs at runtime.
 */
export function defineMiddleware(
  handler: MiddlewareHandler,
): MiddlewareHandler {
  return handler;
}
