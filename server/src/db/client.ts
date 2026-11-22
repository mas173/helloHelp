import { createClient } from '@supabase/supabase-js';
import { config } from '../config';

export const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

// ─── Typed DB Row Interfaces ───────────────────────────────────────────────

export interface User {
  id: string;
  phone_masked: string;
  language_pref: string;
  created_at: string;
  updated_at: string;
}

export interface Call {
  id: string;
  user_id: string | null;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  summary: string | null;
  language: string;
  safety_flag: 'emergency' | 'scam' | 'otp_warning' | 'medicine' | null;
  turn_count: number;
  transcript_turns: Array<{ role: string; text: string; ts: number }>;
  created_at: string;
}

export interface Reminder {
  id: string;
  user_id: string | null;
  phone_masked: string;
  phone_raw: string;
  task: string;
  remind_at_utc: string;
  repeat: 'none' | 'daily' | 'weekly';
  status: 'pending' | 'called' | 'missed' | 'cancelled';
  attempts: number;
  last_attempted_at: string | null;
  created_at: string;
}

export interface Scheme {
  id: string;
  name: string;
  name_hindi: string | null;
  eligibility: string;
  documents: string;
  how_to_apply: string;
  helpline: string | null;
  source_url: string | null;
  language: string;
  keywords: string[];
  created_at: string;
}
