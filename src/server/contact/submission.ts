import {
  ContactValidationError,
  createContactMessage,
} from "@/server/contact/service";
import {jsonResponse} from "@/server/http";
import type {
  ContactFormState,
  ContactMessageInput,
} from "@/shared/ContactMessage";

export interface ContactSubmissionOptions {
  /**
   * Absolute URL of the Page the visitor came from. Forms rendered by the
   * contact Page pass it so the success state survives a missing Referer.
   */
  returnTo?: string;
}

export type ContactSubmissionResult =
  /** The page or endpoint can return this response as-is. */
  | {kind: "response"; response: Response}
  /** A form submission failed validation and should be rendered again. */
  | {form: ContactFormState; kind: "invalid"; redirect: string};

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Reads the submitted values. An unreadable body counts as an empty
 * submission, so it is reported back as validation errors instead of a
 * server error.
 */
async function submissionValues(request: Request): Promise<ContactMessageInput> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await request.json().catch(() => null) as
      Record<string, unknown> | null;
    return {
      email: stringField(body?.email),
      message: stringField(body?.message),
      name: stringField(body?.name),
    };
  }
  const body = await request.formData().catch(() => null);
  return {
    email: stringField(body?.get("email")),
    message: stringField(body?.get("message")),
    name: stringField(body?.get("name")),
  };
}

/**
 * The page a submission is returned to. Only same-origin referrers are
 * accepted so the form cannot be used as an open redirect.
 */
function contactFormRedirect(request: Request): string {
  const url = new URL(request.url);
  const home = new URL("/", url).toString();
  const referrer = request.headers.get("referer");
  if (!referrer) return home;
  try {
    const parsed = new URL(referrer);
    return parsed.origin === url.origin ? parsed.toString() : home;
  } catch {
    // A malformed Referer header is not a submission error; fall back to the
    // site home page rather than failing the request.
    return home;
  }
}

function redirectWithParam(location: string, key: string, value: string): Response {
  const target = new URL(location);
  target.searchParams.set(key, value);
  return Response.redirect(target.toString(), 303);
}

function returnTarget(
  request: Request,
  options: ContactSubmissionOptions,
): string {
  return options.returnTo ?? contactFormRedirect(request);
}

/**
 * Accepts one public contact submission. JSON clients get a JSON response and
 * HTML forms get a redirect on success; a failed HTML form returns the state
 * the contact Page renders, so the visitor's input is not lost.
 */
export async function submitContactForm(
  runtimeEnv: Env,
  request: Request,
  options: ContactSubmissionOptions = {},
): Promise<ContactSubmissionResult> {
  const wantsJson =
    request.headers.get("accept")?.includes("application/json") === true;
  try {
    await createContactMessage(
      runtimeEnv.FEED_DB,
      await submissionValues(request),
    );
  } catch (error) {
    if (error instanceof ContactValidationError) {
      return wantsJson
        ? {
            kind: "response",
            response: jsonResponse({error: error.message}, {status: 400}),
          }
        : {
            form: {errors: error.errors, values: error.values},
            kind: "invalid",
            redirect: returnTarget(request, options),
          };
    }
    throw error;
  }

  return {
    kind: "response",
    response: wantsJson
      ? jsonResponse({ok: true})
      : redirectWithParam(returnTarget(request, options), "sent", "1"),
  };
}
