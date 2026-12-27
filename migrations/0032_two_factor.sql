-- Only the owner's opt-in travels with a snapshot. A restored owner with
-- no matching factor must use explicit operator recovery before password login.
ALTER TABLE auth_user ADD COLUMN twoFactorEnabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE auth_two_factor (
  id TEXT PRIMARY KEY NOT NULL,
  userId TEXT NOT NULL UNIQUE REFERENCES auth_user(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  backupCodes TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 1,
  failedVerificationCount INTEGER NOT NULL DEFAULT 0,
  lockedUntil DATE,
  lastStep INTEGER NOT NULL DEFAULT -1,
  proofSessionId TEXT,
  proofAt INTEGER
);

-- Changing phones must leave the existing factor in place until confirmation.
CREATE TABLE auth_two_factor_setup (
  id TEXT PRIMARY KEY NOT NULL,
  userId TEXT NOT NULL UNIQUE REFERENCES auth_user(id) ON DELETE CASCADE,
  sessionId TEXT NOT NULL REFERENCES auth_session(id) ON DELETE CASCADE,
  replaces TEXT,
  secret TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);

-- Invalidate the password step even for resets performed outside the Worker.
-- Leave the confirmed authenticator and the owner's opt-in untouched.
CREATE TRIGGER auth_password_changed AFTER UPDATE OF password ON auth_account
WHEN OLD.password IS NOT NEW.password
BEGIN
  DELETE FROM auth_verification WHERE identifier LIKE '2fa-%' AND value = NEW.userId;
  DELETE FROM auth_two_factor_setup WHERE userId = NEW.userId;
END;
