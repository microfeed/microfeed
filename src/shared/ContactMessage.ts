export const CONTACT_MESSAGE_STATUSES = {
  NEW: "new",
  READ: "read",
} as const;

export type ContactMessageStatus =
  typeof CONTACT_MESSAGE_STATUSES[keyof typeof CONTACT_MESSAGE_STATUSES];

export const CONTACT_MESSAGE_STATUS_VALUES: readonly ContactMessageStatus[] = [
  CONTACT_MESSAGE_STATUSES.NEW,
  CONTACT_MESSAGE_STATUSES.READ,
];

export const CONTACT_NAME_MAX_LENGTH = 100;
export const CONTACT_EMAIL_MAX_LENGTH = 254;
export const CONTACT_MESSAGE_MAX_LENGTH = 5000;

export interface ContactMessageRecord {
  date_created: string;
  email: string;
  id: string;
  message: string;
  name: string;
  status: ContactMessageStatus;
}

export interface ContactMessageInput {
  email?: string;
  message?: string;
  name?: string;
}

const CONTACT_FIELDS = ["name", "email", "message"] as const;

type ContactField = typeof CONTACT_FIELDS[number];

/**
 * A field people never see and assistive technology never reaches. Only an
 * automated submission fills it, so a non-empty value is discarded instead of
 * stored. The name is deliberately unrelated to the visible fields so form
 * autofill does not mistake it for one.
 */
export const CONTACT_HONEYPOT_FIELD = "mf_contact_extra";

/**
 * Shown when a submission is discarded without naming the reason. It must not
 * describe the trap, and it must not read like a success.
 */
export const CONTACT_REJECTED_SUMMARY =
  "Your message was not sent. Please try again.";

/**
 * One client may send this many messages inside the window before further
 * submissions are refused. The budget is per client marker, never per site.
 */
export const CONTACT_RATE_LIMIT_WINDOW_MINUTES = 10;
export const CONTACT_RATE_LIMIT_MAX_SUBMISSIONS = 5;

export const CONTACT_RATE_LIMIT_SUMMARY =
  "Too many messages were just sent from this connection. " +
  "Please wait a few minutes and try again.";

/**
 * Shown above a rejected public contact form. Each invalid field also carries
 * its own message so the visitor knows exactly what to fix.
 */
export const CONTACT_FORM_ERROR_SUMMARY =
  "Your message was not sent. Please check the highlighted fields and try again.";

export type ContactFormErrors = Partial<Record<ContactField, string>>;

export interface ContactFormValues {
  email: string;
  message: string;
  name: string;
}

/**
 * The state a rejected submission exposes to the contact page render. Values
 * are the visitor's normalized input so the form can be repopulated. A
 * rejection that does not belong to one field, such as a discarded automated
 * submission, carries only a summary.
 */
export interface ContactFormState {
  errors: ContactFormErrors;
  summary?: string;
  values: ContactFormValues;
}

/**
 * Normalization only tidies what the visitor typed. Length limits are enforced
 * by validation so an over-long submission is explained instead of silently
 * truncated.
 */
export function normalizeContactName(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

export function normalizeContactEmail(value: string): string {
  return value.trim().toLocaleLowerCase("en-US");
}

export function normalizeContactMessage(value: string): string {
  return value.trim();
}

export function validateContactName(value: string): string | null {
  if (!value) return "A name is required.";
  if (value.length > CONTACT_NAME_MAX_LENGTH) {
    return `Names are limited to ${CONTACT_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateContactEmail(value: string): string | null {
  if (!value) return "An email address is required.";
  if (value.length > CONTACT_EMAIL_MAX_LENGTH) {
    return `Email addresses are limited to ${CONTACT_EMAIL_MAX_LENGTH} characters.`;
  }
  // A pragmatic email shape: local@domain with a dot in the domain.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validateContactMessage(value: string): string | null {
  if (!value) return "A message is required.";
  if (value.length > CONTACT_MESSAGE_MAX_LENGTH) {
    return `Messages are limited to ${CONTACT_MESSAGE_MAX_LENGTH} characters.`;
  }
  return null;
}

/**
 * Validates every contact field at once so a visitor can fix all of the
 * problems in one attempt instead of discovering them one at a time.
 */
export function validateContactForm(
  values: ContactFormValues,
): ContactFormErrors {
  const errors: ContactFormErrors = {};
  const nameError = validateContactName(values.name);
  if (nameError) errors.name = nameError;
  const emailError = validateContactEmail(values.email);
  if (emailError) errors.email = emailError;
  const messageError = validateContactMessage(values.message);
  if (messageError) errors.message = messageError;
  return errors;
}

export function contactFormHasErrors(errors: ContactFormErrors): boolean {
  return CONTACT_FIELDS.some((field) => Boolean(errors[field]));
}

/**
 * The first field message, used where one line has to stand for the whole
 * submission, such as a JSON error body.
 */
export function contactFormErrorMessage(errors: ContactFormErrors): string {
  for (const field of CONTACT_FIELDS) {
    const message = errors[field];
    if (message) return message;
  }
  return CONTACT_FORM_ERROR_SUMMARY;
}

/**
 * Optional theme render-context keys for the contact Page. They are plain
 * strings so Mustache sections can both test and print them, and every key is
 * empty on a fresh form so installed themes never need to change.
 */
export const CONTACT_THEME_KEYS = [
  "contact_email",
  "contact_email_error",
  "contact_error",
  "contact_field_errors",
  "contact_message",
  "contact_message_error",
  "contact_name",
  "contact_name_error",
] as const;

export type ContactFormThemeContext = Record<
  typeof CONTACT_THEME_KEYS[number],
  string
>;

export function contactFormThemeContext(
  form?: ContactFormState,
): ContactFormThemeContext {
  const errors = form?.errors ?? {};
  const hasFieldErrors = contactFormHasErrors(errors);
  return {
    contact_email: form?.values.email ?? "",
    contact_email_error: errors.email ?? "",
    contact_error: form?.summary ??
      (hasFieldErrors ? CONTACT_FORM_ERROR_SUMMARY : ""),
    contact_field_errors: hasFieldErrors ? "true" : "",
    contact_message: form?.values.message ?? "",
    contact_message_error: errors.message ?? "",
    contact_name: form?.values.name ?? "",
    contact_name_error: errors.name ?? "",
  };
}
