-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone_masked TEXT NOT NULL UNIQUE,
  language_pref TEXT DEFAULT 'hi',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Calls table
CREATE TABLE IF NOT EXISTS calls (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  started_at TIMESTAMPTZ DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  summary TEXT,
  language TEXT DEFAULT 'hi',
  safety_flag TEXT, -- 'emergency' | 'scam' | 'otp_warning' | 'medicine' | null
  turn_count INTEGER DEFAULT 0,
  transcript_turns JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Reminders table
CREATE TABLE IF NOT EXISTS reminders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id),
  phone_masked TEXT NOT NULL,
  phone_raw TEXT NOT NULL,
  task TEXT NOT NULL,
  remind_at_utc TIMESTAMPTZ NOT NULL,
  repeat TEXT DEFAULT 'none', -- 'none' | 'daily' | 'weekly'
  status TEXT DEFAULT 'pending', -- 'pending' | 'called' | 'missed' | 'cancelled'
  attempts INTEGER DEFAULT 0,
  last_attempted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Schemes table (read-only knowledge base)
CREATE TABLE IF NOT EXISTS schemes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  name_hindi TEXT,
  eligibility TEXT NOT NULL,
  documents TEXT NOT NULL,
  how_to_apply TEXT NOT NULL,
  helpline TEXT,
  source_url TEXT,
  language TEXT DEFAULT 'hi',
  keywords TEXT[], -- for fuzzy search
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_reminders_status_time ON reminders(status, remind_at_utc);
CREATE INDEX IF NOT EXISTS idx_calls_user_id ON calls(user_id);
CREATE INDEX IF NOT EXISTS idx_schemes_keywords ON schemes USING GIN(keywords);

-- Row Level Security
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE schemes ENABLE ROW LEVEL SECURITY;

-- Service role bypass (server uses service key, so it can do everything)
CREATE POLICY "service_role_all_users" ON users FOR ALL TO service_role USING (true);
CREATE POLICY "service_role_all_calls" ON calls FOR ALL TO service_role USING (true);
CREATE POLICY "service_role_all_reminders" ON reminders FOR ALL TO service_role USING (true);
CREATE POLICY "service_role_all_schemes" ON schemes FOR ALL TO service_role USING (true);

-- Public read for schemes only (anon can read scheme info)
CREATE POLICY "public_read_schemes" ON schemes FOR SELECT TO anon USING (true);
