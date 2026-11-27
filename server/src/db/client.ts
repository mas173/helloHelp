import { createClient } from '@supabase/supabase-js';
import { config } from '../config';

// Supabase is optional at startup (the app must start with no
// keys). createClient throws on an empty URL, so an unconfigured
// install gets a placeholder client whose queries fail at call
// time — the API routes already return 500 on a DB error —
// instead of crashing the import. Check `supabaseConfigured`
// (or /health) to tell a missing key from a real outage.
export const supabaseConfigured = config.providers.supabase;

export const supabase = createClient(
  config.supabaseUrl || 'https://placeholder.supabase.co',
  config.supabaseServiceKey || 'placeholder-key',
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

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
  // Phase 5: caller phone (masked) and per-call AI cost. New rows
  // store no transcript_turns; old rows keep theirs until the
  // retention job clears them.
  phone_masked?: string | null;
  stt_seconds?: number | null;
  tts_chars?: number | null;
  gemini_input_tokens?: number | null;
  gemini_output_tokens?: number | null;
  cost_inr?: number | null;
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
