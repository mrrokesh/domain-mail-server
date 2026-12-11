-- Self-serve sign-ups must prove they own their email address before they can add a domain
-- or create mailboxes. The verification link is a signed, expiring token, so no token table
-- is needed; only the result is stored.
--
-- Every account that exists today is treated as verified, so nobody is locked out.

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;
