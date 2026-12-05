-- Better Auth 1.7 adds resource-bound grants and single-use code tracking.
-- Keep microfeed's legacy type/public/resource columns for snapshot and API
-- policy compatibility; the provider uses the new columns below.
ALTER TABLE oauth_client ADD COLUMN applicationType TEXT;
ALTER TABLE oauth_client ADD COLUMN clientDiscoveryId TEXT;
ALTER TABLE oauth_client ADD COLUMN clientCredentialsScopes TEXT DEFAULT '[]';
ALTER TABLE oauth_client ADD COLUMN backchannelLogoutUri TEXT;
ALTER TABLE oauth_client ADD COLUMN backchannelLogoutSessionRequired INTEGER;
ALTER TABLE oauth_client ADD COLUMN jwks TEXT;
ALTER TABLE oauth_client ADD COLUMN jwksUri TEXT;
ALTER TABLE oauth_client ADD COLUMN dpopBoundAccessTokens INTEGER DEFAULT 0;
UPDATE oauth_client SET applicationType = CASE type
  WHEN 'native' THEN 'native' WHEN 'web' THEN 'web' ELSE NULL END;

ALTER TABLE oauth_access_token ADD COLUMN authorizationCodeId TEXT;
ALTER TABLE oauth_access_token ADD COLUMN resources TEXT;
ALTER TABLE oauth_access_token ADD COLUMN requestedUserInfoClaims TEXT;
ALTER TABLE oauth_access_token ADD COLUMN revoked DATE;
ALTER TABLE oauth_access_token ADD COLUMN confirmation TEXT;
ALTER TABLE oauth_refresh_token ADD COLUMN authorizationCodeId TEXT;
ALTER TABLE oauth_refresh_token ADD COLUMN resources TEXT;
ALTER TABLE oauth_refresh_token ADD COLUMN requestedUserInfoClaims TEXT;
ALTER TABLE oauth_refresh_token ADD COLUMN rotatedAt DATE;
ALTER TABLE oauth_refresh_token ADD COLUMN rotationReplayResponse TEXT;
ALTER TABLE oauth_refresh_token ADD COLUMN rotationReplayExpiresAt DATE;
ALTER TABLE oauth_refresh_token ADD COLUMN confirmation TEXT;
ALTER TABLE oauth_consent ADD COLUMN resources TEXT;
ALTER TABLE oauth_consent ADD COLUMN requestedUserInfoClaims TEXT;

UPDATE oauth_access_token SET resources = json_array(resource) WHERE resource IS NOT NULL;
UPDATE oauth_refresh_token SET resources = json_array(resource) WHERE resource IS NOT NULL;
CREATE INDEX oauth_access_token_authorizationCodeId_idx ON oauth_access_token(authorizationCodeId);
CREATE INDEX oauth_refresh_token_authorizationCodeId_idx ON oauth_refresh_token(authorizationCodeId);

CREATE TABLE oauth_resource (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  accessTokenTtl INTEGER,
  refreshTokenTtl INTEGER,
  signingAlgorithm TEXT,
  signingKeyId TEXT,
  allowedScopes TEXT,
  customClaims TEXT,
  dpopBoundAccessTokensRequired INTEGER DEFAULT 0,
  disabled INTEGER DEFAULT 0,
  createdAt DATE,
  updatedAt DATE,
  policyVersion INTEGER DEFAULT 1,
  metadata TEXT
);
CREATE TABLE oauth_client_resource (
  id TEXT PRIMARY KEY NOT NULL,
  clientId TEXT NOT NULL REFERENCES oauth_client(clientId) ON DELETE CASCADE,
  resourceId TEXT NOT NULL REFERENCES oauth_resource(identifier) ON DELETE CASCADE,
  metadata TEXT,
  createdAt DATE
);
CREATE UNIQUE INDEX oauth_client_resource_clientId_resourceId_uidx ON oauth_client_resource(clientId, resourceId);
CREATE INDEX oauth_client_resource_clientId_idx ON oauth_client_resource(clientId);
CREATE INDEX oauth_client_resource_resourceId_idx ON oauth_client_resource(resourceId);
CREATE TABLE oauth_client_assertion (id TEXT PRIMARY KEY NOT NULL, expiresAt DATE NOT NULL);

-- The new provider purpose-binds verification identifiers. Restart pending
-- authorizations without touching accounts, sessions, passkeys, or issued grants.
DELETE FROM auth_verification WHERE json_valid(value)
  AND json_type(value, '$.query.client_id') = 'text';
