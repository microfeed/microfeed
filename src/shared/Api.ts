export interface ApiAccessSettings {
  enabled: boolean;
  publicDocsEnabled: boolean;
}

export const API_KEY_SCOPES = ["content:read", "content:write"] as const;
export type ApiKeyScope = typeof API_KEY_SCOPES[number];
export const API_KEY_NAME_MAX_LENGTH = 80;

/**
 * The API key name rule, shared by the rename dialog and the server so the
 * two cannot drift.
 */
export function validateApiKeyName(value: string): string | null {
  const name = value.trim();
  if (!name) return "Enter a name for this API key.";
  if (name.length > API_KEY_NAME_MAX_LENGTH) {
    return `API key names are limited to ${API_KEY_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

export interface ApiKeyRecord {
  apiKey: string;
  createdAtMs: number;
  id: string;
  name: string;
  scopes: ApiKeyScope[];
  updatedAtMs: number;
}

export function updateApiAccessEnabled(
  settings: ApiAccessSettings,
  enabled: boolean,
): ApiAccessSettings {
  return {
    ...settings,
    enabled,
    publicDocsEnabled: enabled ? settings.publicDocsEnabled : false,
  };
}

export function resolveApiAccessSettings(value: unknown): ApiAccessSettings {
  const settings = value && typeof value === "object"
    ? value as Record<string, unknown>
    : {};
  const enabled = settings.enabled === true;
  return {
    enabled,
    publicDocsEnabled: typeof settings.publicDocsEnabled === "boolean"
      ? settings.publicDocsEnabled
      : enabled,
  };
}
