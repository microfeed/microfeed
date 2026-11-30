-- Approval is server-owned; dynamic MCP registrations retain their existing policy.
ALTER TABLE oauth_client ADD COLUMN apiApproved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_client ADD COLUMN apiEnabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_client ADD COLUMN apiScopes TEXT NOT NULL DEFAULT '[]';
ALTER TABLE oauth_client ADD COLUMN apiRevision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE oauth_access_token ADD COLUMN apiRevision INTEGER;
ALTER TABLE oauth_refresh_token ADD COLUMN apiRevision INTEGER;
UPDATE oauth_client SET apiApproved = 1, apiEnabled = 1,
  apiScopes = '["content:read","content:write","offline_access"]'
WHERE clientId = 'microfeed-cli';
INSERT OR IGNORE INTO oauth_client
(id, clientId, name, redirectUris, public, type, requirePKCE, skipConsent, disabled,
 scopes, tokenEndpointAuthMethod, grantTypes, responseTypes, createdAt, updatedAt,
 apiApproved, apiEnabled, apiScopes)
VALUES
('microfeed-apple', 'microfeed-apple', 'microfeed for Apple', '[]', 1, 'native', 1, 0, 0,
 '["content:read","content:write","offline_access"]', 'none', '["authorization_code","refresh_token"]', '["code"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
 1, 0, '["content:read","content:write","offline_access"]'),
('microfeed-android', 'microfeed-android', 'microfeed for Android', '[]', 1, 'native', 1, 0, 0,
 '["content:read","content:write","offline_access"]', 'none', '["authorization_code","refresh_token"]', '["code"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
 1, 0, '["content:read","content:write","offline_access"]'),
('microfeed-browser-extension', 'microfeed-browser-extension', 'microfeed browser extension', '[]', 1, 'user-agent-based', 1, 0, 0,
 '["content:read","content:write","offline_access"]', 'none', '["authorization_code","refresh_token"]', '["code"]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
 1, 0, '["content:read","content:write","offline_access"]');

-- Portable public registration configuration. OAuth clients remain the provider
-- model; this contains no secrets, sessions, tokens or MCP registrations.
CREATE TABLE approved_api_apps (
  clientId TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
  redirectUris TEXT NOT NULL, scopes TEXT NOT NULL, enabled INTEGER NOT NULL
);
INSERT INTO approved_api_apps
SELECT clientId, name, type, redirectUris, apiScopes, apiEnabled AND NOT coalesce(disabled, 0)
FROM oauth_client WHERE apiApproved = 1 AND clientId != 'microfeed-cli';
CREATE TRIGGER approved_api_apps_insert AFTER INSERT ON oauth_client
WHEN NEW.apiApproved = 1 AND NEW.clientId != 'microfeed-cli' BEGIN
  INSERT INTO approved_api_apps VALUES (NEW.clientId, NEW.name, NEW.type, NEW.redirectUris, NEW.apiScopes, NEW.apiEnabled AND NOT coalesce(NEW.disabled, 0))
  ON CONFLICT(clientId) DO UPDATE SET name = excluded.name, type = excluded.type,
    redirectUris = excluded.redirectUris, scopes = excluded.scopes, enabled = excluded.enabled;
END;
CREATE TRIGGER approved_api_apps_update AFTER UPDATE ON oauth_client
WHEN NEW.apiApproved = 1 AND NEW.clientId != 'microfeed-cli' BEGIN
  INSERT INTO approved_api_apps VALUES (NEW.clientId, NEW.name, NEW.type, NEW.redirectUris, NEW.apiScopes, NEW.apiEnabled AND NOT coalesce(NEW.disabled, 0))
  ON CONFLICT(clientId) DO UPDATE SET name = excluded.name, type = excluded.type,
    redirectUris = excluded.redirectUris, scopes = excluded.scopes, enabled = excluded.enabled;
END;
CREATE TRIGGER approved_api_apps_unapprove AFTER UPDATE OF apiApproved ON oauth_client
WHEN NEW.apiApproved = 0 BEGIN
  DELETE FROM approved_api_apps WHERE clientId = OLD.clientId;
END;
