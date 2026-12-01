import {
  CONTACT_MESSAGE_STATUSES,
  CONTACT_RATE_LIMIT_MAX_SUBMISSIONS,
  CONTACT_RATE_LIMIT_SUMMARY,
  CONTACT_RATE_LIMIT_WINDOW_MINUTES,
  contactFormErrorMessage,
  contactFormHasErrors,
  normalizeContactEmail,
  normalizeContactMessage,
  normalizeContactName,
  type ContactFormErrors,
  type ContactFormValues,
  type ContactMessageInput,
  type ContactMessageRecord,
  type ContactMessageStatus,
  validateContactForm,
} from "@/shared/ContactMessage";
import {randomShortUUID} from "@/shared/StringUtils";

export class ContactRequestError extends Error {}

/**
 * A rejected public submission. The per-field errors and normalized values
 * let the contact Page explain the failure and keep what the visitor typed.
 */
export class ContactValidationError extends ContactRequestError {
  readonly errors: ContactFormErrors;
  readonly values: ContactFormValues;

  constructor(errors: ContactFormErrors, values: ContactFormValues) {
    super(contactFormErrorMessage(errors));
    this.name = "ContactValidationError";
    this.errors = errors;
    this.values = values;
  }
}

/**
 * One client has used its whole submission window. The message is refusable
 * without naming the client, and no row is written.
 */
export class ContactRateLimitError extends ContactRequestError {
  constructor() {
    super(CONTACT_RATE_LIMIT_SUMMARY);
    this.name = "ContactRateLimitError";
  }
}

interface ContactMessageRow extends Record<string, unknown> {
  created_at: string;
  email: string;
  id: string;
  message: string;
  name: string;
  status: string;
}

function recordFromRow(row: ContactMessageRow): ContactMessageRecord {
  return {
    date_created: String(row.created_at),
    email: String(row.email),
    id: String(row.id),
    message: String(row.message),
    name: String(row.name),
    status: row.status === CONTACT_MESSAGE_STATUSES.READ
      ? CONTACT_MESSAGE_STATUSES.READ
      : CONTACT_MESSAGE_STATUSES.NEW,
  };
}

function validatedValues(input: ContactMessageInput): ContactFormValues {
  const values = normalizeContactValues(input);
  const errors = validateContactForm(values);
  if (contactFormHasErrors(errors)) {
    throw new ContactValidationError(errors, values);
  }
  return values;
}

/**
 * Tidies submitted values without judging them. A discarded submission still
 * exposes what the visitor typed so the form can be repopulated.
 */
export function normalizeContactValues(
  input: ContactMessageInput,
): ContactFormValues {
  return {
    email: normalizeContactEmail(input.email ?? ""),
    message: normalizeContactMessage(input.message ?? ""),
    name: normalizeContactName(input.name ?? ""),
  };
}

/**
 * Optional submission context. A client marker groups one client's submissions
 * into one rate-limit window; without one, the submission cannot be attributed
 * to a client and the budget is not enforced.
 */
export interface ContactSubmissionContext {
  clientMarker?: string | null;
  now?: Date;
}

/**
 * Public contact-form submission. Validates the input and inserts a new
 * message with status "new". Never throws for duplicate or conflicting rows;
 * each submission is a fresh row unless the client's window is exhausted.
 */
export async function createContactMessage(
  database: D1Database,
  input: ContactMessageInput,
  context: ContactSubmissionContext = {},
): Promise<ContactMessageRecord> {
  const {email, message, name} = validatedValues(input);
  const id = randomShortUUID();
  const now = context.now ?? new Date();
  const createdAt = now.toISOString();
  const record: ContactMessageRecord = {
    date_created: createdAt,
    email,
    id,
    message,
    name,
    status: CONTACT_MESSAGE_STATUSES.NEW,
  };
  const clientMarker = context.clientMarker?.trim() || null;
  const windowStart = new Date(
    now.getTime() - CONTACT_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
  ).toISOString();
  // The count and the insert are one statement, so two submissions racing from
  // the same client cannot both slip past the last free slot. A submission
  // without a marker cannot be attributed to a client, so it skips the budget.
  const inserted = await database.prepare(`
    INSERT INTO contact_messages
      (id, name, email, message, status, created_at, client_marker)
    SELECT ?, ?, ?, ?, ?, ?, ?
    WHERE ? IS NULL OR (
      SELECT COUNT(*) FROM contact_messages
      WHERE client_marker = ? AND created_at >= ?
    ) < ?
  `).bind(
    id,
    name,
    email,
    message,
    CONTACT_MESSAGE_STATUSES.NEW,
    createdAt,
    clientMarker,
    clientMarker,
    clientMarker,
    windowStart,
    CONTACT_RATE_LIMIT_MAX_SUBMISSIONS,
  ).run();
  if ((inserted.meta.changes ?? 0) === 0) {
    throw new ContactRateLimitError();
  }
  return record;
}

export async function getContactMessageById(
  database: D1Database,
  id: string,
): Promise<ContactMessageRecord | null> {
  const row = await database.prepare(
    "SELECT * FROM contact_messages WHERE id = ? LIMIT 1",
  ).bind(id).first<ContactMessageRow>();
  return row ? recordFromRow(row) : null;
}

export async function listContactMessages(
  database: D1Database,
): Promise<ContactMessageRecord[]> {
  const result = await database.prepare(`
    SELECT * FROM contact_messages
    ORDER BY created_at DESC, id
  `).all();
  return result.results.map((row) => recordFromRow(row as ContactMessageRow));
}

export async function markContactMessageRead(
  database: D1Database,
  id: string,
): Promise<ContactMessageRecord | null> {
  const existing = await getContactMessageById(database, id);
  if (!existing) return null;
  if (existing.status === CONTACT_MESSAGE_STATUSES.READ) return existing;
  await database.prepare(`
    UPDATE contact_messages SET status = ?
    WHERE id = ?
  `).bind(CONTACT_MESSAGE_STATUSES.READ, id).run();
  return {...existing, status: CONTACT_MESSAGE_STATUSES.READ};
}

export async function deleteContactMessage(
  database: D1Database,
  id: string,
): Promise<boolean> {
  const result = await database.prepare(
    "DELETE FROM contact_messages WHERE id = ?",
  ).bind(id).run();
  return (result.meta.changes ?? 0) > 0;
}

export function contactMessageStatus(
  value: unknown,
): ContactMessageStatus | null {
  return value === CONTACT_MESSAGE_STATUSES.READ ||
      value === CONTACT_MESSAGE_STATUSES.NEW
    ? (value as ContactMessageStatus)
    : null;
}
