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

export const CONTACT_FIELDS = ["name", "email", "message"] as const;

export type ContactField = typeof CONTACT_FIELDS[number];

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
 * are the visitor's normalized input so the form can be repopulated.
 */
export interface ContactFormState {
  errors: ContactFormErrors;
  values: ContactFormValues;
}

export function normalizeContactName(value: string): string {
  return value.trim().replace(/\s+/gu, " ").slice(0, CONTACT_NAME_MAX_LENGTH);
}

export function normalizeContactEmail(value: string): string {
  return value.trim().toLocaleLowerCase("en-US")
    .slice(0, CONTACT_EMAIL_MAX_LENGTH);
}

export function normalizeContactMessage(value: string): string {
  return value.trim().slice(0, CONTACT_MESSAGE_MAX_LENGTH);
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
 * Optional theme render-context keys for the contact Page. They are plain
 * strings so Mustache sections can both test and print them, and every key is
 * empty on a fresh form so installed themes never need to change.
 */
export interface ContactFormThemeContext {
  contact_email: string;
  contact_email_error: string;
  contact_error: string;
  contact_message: string;
  contact_message_error: string;
  contact_name: string;
  contact_name_error: string;
}

export function contactFormThemeContext(
  form?: ContactFormState,
): ContactFormThemeContext {
  const errors = form?.errors ?? {};
  return {
    contact_email: form?.values.email ?? "",
    contact_email_error: errors.email ?? "",
    contact_error: contactFormHasErrors(errors) ? CONTACT_FORM_ERROR_SUMMARY : "",
    contact_message: form?.values.message ?? "",
    contact_message_error: errors.message ?? "",
    contact_name: form?.values.name ?? "",
    contact_name_error: errors.name ?? "",
  };
}
