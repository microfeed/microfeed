-- Official apps ship their own connection details. Instance owners only need
-- to enable the API and approve browser consent, not register each product.
-- Changed policy revisions invalidate grants/codes issued under old settings.
UPDATE oauth_client SET name = 'microfeed for Apple', type = 'native',
  redirectUris = '["org.microfeed.apple:/oauth/callback"]',
  scopes = '["content:read","content:write","offline_access"]',
  apiScopes = '["content:read","content:write","offline_access"]',
  apiEnabled = 1, public = 1, requirePKCE = 1, skipConsent = 0,
  disabled = 0, tokenEndpointAuthMethod = 'none',
  apiRevision = apiRevision + 1, updatedAt = CURRENT_TIMESTAMP
WHERE clientId = 'microfeed-apple' AND apiApproved = 1;

UPDATE oauth_client SET name = 'microfeed for Android', type = 'native',
  redirectUris = '["org.microfeed.android:/oauth/callback"]',
  scopes = '["content:read","content:write","offline_access"]',
  apiScopes = '["content:read","content:write","offline_access"]',
  apiEnabled = 1, public = 1, requirePKCE = 1, skipConsent = 0,
  disabled = 0, tokenEndpointAuthMethod = 'none',
  apiRevision = apiRevision + 1, updatedAt = CURRENT_TIMESTAMP
WHERE clientId = 'microfeed-android' AND apiApproved = 1;

-- Exact published extension callbacks will ship with the official extension.
UPDATE oauth_client SET name = 'microfeed browser extension', type = 'user-agent-based',
  redirectUris = '[]',
  scopes = '["content:read","content:write","offline_access"]',
  apiScopes = '["content:read","content:write","offline_access"]',
  apiEnabled = 0, public = 1, requirePKCE = 1, skipConsent = 0,
  disabled = 0, tokenEndpointAuthMethod = 'none',
  apiRevision = apiRevision + 1, updatedAt = CURRENT_TIMESTAMP
WHERE clientId = 'microfeed-browser-extension' AND apiApproved = 1;
