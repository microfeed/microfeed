-- Spam and burst control for the public contact form. Each accepted
-- submission records a keyed, truncated HMAC of the client address so one
-- client's submissions can share a rate-limit window. The address itself is
-- never stored. Existing rows keep a NULL marker, so reads and admin actions
-- are unaffected.

ALTER TABLE contact_messages ADD COLUMN client_marker TEXT;

CREATE INDEX IF NOT EXISTS contact_messages_client_marker
ON contact_messages (client_marker, created_at);
