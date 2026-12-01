import {env} from "cloudflare:workers";
import type {APIRoute} from "astro";

import {
  contactReturnUrl,
  redirectWithParam,
  submitContactForm,
} from "@/server/contact/submission";

/**
 * Public contact-form submission endpoint. JSON clients get a JSON response.
 * HTML forms that still post here keep the redirect-after-post contract:
 * `?sent=1` after a stored message and `?error=1` after a rejected one. The
 * bundled themes post to the contact Page itself so a rejected submission can
 * be rendered with its error state instead.
 *
 * This route is public by design: it must never require admin authentication.
 * It is a page-form endpoint, not part of the versioned `/api` contract.
 */
export const POST: APIRoute = async ({request}) => {
  const result = await submitContactForm(env, request);
  if (result.kind === "response") return result.response;
  return redirectWithParam(contactReturnUrl(request), "error", "1");
};
