-- Mailbox login password, encrypted with the data key (AES-256-GCM, iv:tag:ciphertext hex).
-- Lets the owner connect Outlook, Apple Mail or a phone, and lets the app log in to the mailbox.
-- Null on mailboxes created before this migration; one is generated the first time it is needed.
ALTER TABLE mailboxes ADD COLUMN IF NOT EXISTS mail_password_enc TEXT;
