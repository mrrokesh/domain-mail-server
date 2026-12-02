-- GST invoice PDF path + mobile push device tokens.

ALTER TABLE gst_invoices
  ADD COLUMN IF NOT EXISTS pdf_path TEXT;

CREATE TABLE IF NOT EXISTS device_push_tokens (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform        TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web', 'expo')),
  token           TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (token)
);

CREATE INDEX IF NOT EXISTS device_push_tokens_user_idx
  ON device_push_tokens (organization_id, user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mrrokesh_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON device_push_tokens TO mrrokesh_app;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'device_push_tokens grants skipped';
END $$;

ALTER TABLE device_push_tokens ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'device_push_tokens' AND policyname = 'device_push_tokens_org'
  ) THEN
    CREATE POLICY device_push_tokens_org ON device_push_tokens
      USING (
        NULLIF(current_setting('app.current_org_id', true), '') IS NOT NULL
        AND organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
      )
      WITH CHECK (
        NULLIF(current_setting('app.current_org_id', true), '') IS NOT NULL
        AND organization_id = NULLIF(current_setting('app.current_org_id', true), '')::uuid
      );
  END IF;
END $$;
