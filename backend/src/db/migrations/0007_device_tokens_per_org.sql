-- A device token was unique across all organizations. Registering a phone that
-- was used on another organization's account then failed: row-level security
-- hides the other organization's row, so the upsert could not update it.
-- Tokens are now unique per organization, and the app removes its token on sign-out.

ALTER TABLE device_push_tokens DROP CONSTRAINT IF EXISTS device_push_tokens_token_key;

CREATE UNIQUE INDEX IF NOT EXISTS device_push_tokens_org_token_unique
  ON device_push_tokens (organization_id, token);
