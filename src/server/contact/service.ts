import {
  CONTACT_FORM_ERROR_SUMMARY,
  CONTACT_MESSAGE_STATUSES,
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
    super(
      errors.name ?? errors.email ?? errors.message ??
        CONTACT_FORM_ERROR_SUMMARY,
    );
    this.name = "ContactValidationError";
    this.errors = errors;
    this.values = values;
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
  const values: ContactFormValues = {
    email: normalizeContactEmail(input.email ?? ""),
    message: normalizeContactMessage(input.message ?? ""),
    name: normalizeContactName(input.name ?? ""),
  };
  const errors = validateContactForm(values);
  if (contactFormHasErrors(errors)) {
    throw new ContactValidationError(errors, values);
  }
  return values;
}

/**
 * Public contact-form submission. Validates the input and inserts a new
 * message with status "new". Never throws for duplicate or conflicting rows;
 * each submission is a fresh row.
 */
export async function createContactMessage(
  database: D1Database,
  input: ContactMessageInput,
): Promise<ContactMessageRecord> {
  const {email, message, name} = validatedValues(input);
  const id = randomShortUUID();
  const now = new Date().toISOString();
  await database.prepare(`
    INSERT INTO contact_messages (id, name, email, message, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    name,
    email,
    message,
    CONTACT_MESSAGE_STATUSES.NEW,
    now,
  ).run();
  return {
    date_created: now,
    email,
    id,
    message,
    name,
    status: CONTACT_MESSAGE_STATUSES.NEW,
  };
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
