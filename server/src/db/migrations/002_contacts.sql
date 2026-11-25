-- Phase 3: trusted contacts for escalation.
--
-- One row per trusted contact of one elderly caller. The caller is
-- identified only by their masked phone (user_phone_masked) — the
-- caller's raw number is never stored here. The contact's raw
-- number (phone_raw) IS stored, because escalation has to call it;
-- it is never returned by /api/contacts, only phone_masked is.
-- A contact is usable for escalation only when consent is true.

CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_phone_masked TEXT NOT NULL,
  phone_raw TEXT NOT NULL,
  phone_masked TEXT NOT NULL,
  name TEXT NOT NULL,
  relationship TEXT,
  priority INTEGER NOT NULL DEFAULT 1,
  consent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contacts_user_phone ON contacts(user_phone_masked, priority);
CREATE INDEX IF NOT EXISTS idx_contacts_consent ON contacts(user_phone_masked, consent, priority);

ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_all_contacts" ON contacts FOR ALL TO service_role USING (true);
