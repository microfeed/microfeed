export interface AccountSessionSummary {
  createdAt: string;
  current: boolean;
  expiresAt: string;
  id: string;
  ipAddress: string | null;
  updatedAt: string;
  userAgent: string | null;
}

export interface AccountPasskeySummary {
  backedUp: boolean;
  createdAt: string | null;
  deviceType: string;
  id: string;
  name: string;
  provider: string | null;
}

export const PASSKEY_NAME_MAX_LENGTH = 64;

/**
 * Keeps passkey names usable across the add and rename surfaces: 1-64
 * printable characters, free of invisible control and format characters.
 */
export function validatePasskeyName(value: string): string | null {
  const name = value.trim();
  if (!name) return "Enter a name for this passkey.";
  if (Array.from(name).length > PASSKEY_NAME_MAX_LENGTH) {
    return `Passkey names are limited to ${PASSKEY_NAME_MAX_LENGTH} characters.`;
  }
  if (/[\p{Cc}\p{Cf}]/u.test(name)) {
    return "Passkey names cannot contain control characters.";
  }
  return null;
}
