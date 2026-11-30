import { z } from 'zod';
import path from 'path';
import dotenv from 'dotenv';

// The README puts .env at the repo root, but `npm run dev` runs
// from server/ — and a bare dotenv.config() only reads .env from
// the working directory, so a root .env was silently ignored and
// the server kept starting "without keys" even with real values
// in it. Load both: server/.env first (existing behaviour), then
// the repo-root .env as a fallback. dotenv never overrides a
// variable that is already set, so the first file found wins.
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

// Provider keys are optional: the server must start and show its
// main screen with no keys at all (submission rule — a reviewer
// starts the app with no .env file). Anything that needs a key
// fails at call time with the provider's error, and /health
// reports which providers are configured, so the missing key is
// visible instead of fatal. Only a malformed value (e.g. a
// non-numeric PORT, or a non-URL SUPABASE_URL/BASE_URL when set)
// still stops startup.

const envSchema = z.object({
  PORT: z.string().default('3000').transform(Number),
  NODE_ENV: z.string().default(isTest ? 'test' : 'development'),
  API_KEY: z.string().default(isTest ? 'test_api_key' : ''),

  SARVAM_API_KEY: z.string().default(isTest ? 'test_sarvam_key' : ''),
  GEMINI_API_KEY: z.string().default(isTest ? 'test_gemini_key' : ''),

  // Model names — env-configurable, defaults are the currently used
  // models. Do not change a default without verifying the new model
  // against the provider docs first (see docs/phase-0-verification.md).
  SARVAM_STT_MODEL: z.string().default('saaras:v4'),
  SARVAM_TTS_MODEL: z.string().default('bulbul:v3'),
  SARVAM_TTS_SPEAKER: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),

  // STT language sent when the caller's language is not known yet.
  // 'hi-IN' is the default. 'auto' means "let Saaras detect" — only
  // Saaras v4 supports it; on older models it falls back to 'hi-IN'
  // (see resolveSttLanguageCode in pipeline/language.ts).
  SARVAM_STT_LANGUAGE: z.string().default('hi-IN'),

  EXOTEL_SID: z.string().default(isTest ? 'test_exotel_sid' : ''),
  EXOTEL_API_KEY: z.string().default(''),
  EXOTEL_TOKEN: z.string().default(isTest ? 'test_exotel_token' : ''),
  EXOTEL_SUBDOMAIN: z.string().default('api.exotel.com'),
  EXOTEL_CALLER_ID: z.string().default(isTest ? '08012345678' : ''),
  EXOTEL_APP_ID: z.string().default(isTest ? 'test_app_id' : ''),
  EXOTEL_BOT_ID: z.string().default('hellohelp'),
  EXOTEL_FLOW_URL: z.string().default(''),

  SUPABASE_URL: z.string().default(isTest ? 'https://example.supabase.co' : '').refine(
    (val) => isTest || val === '' || z.string().url().safeParse(val).success,
    'SUPABASE_URL must be a valid URL when set'
  ),
  SUPABASE_SERVICE_KEY: z.string().default(isTest ? 'test_service_key' : ''),
  SUPABASE_SECRET_KEY: z.string().default(''),

  BASE_URL: z.string().default(isTest ? 'http://localhost:3000' : '').refine(
    (val) => isTest || val === '' || z.string().url().safeParse(val).success,
    'BASE_URL must be a valid URL when set'
  ),
  LOG_LEVEL: z.string().default('info'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  if (!isTest) {
    process.exit(1);
  }
}

const env = parsed.success
  ? parsed.data
  : envSchema.parse({
      API_KEY: 'test_api_key',
      SARVAM_API_KEY: 'test_sarvam_key',
      GEMINI_API_KEY: 'test_gemini_key',
      EXOTEL_SID: 'test_exotel_sid',
      EXOTEL_TOKEN: 'test_exotel_token',
      EXOTEL_CALLER_ID: '08012345678',
      EXOTEL_APP_ID: 'test_app_id',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_KEY: 'test_service_key',
      BASE_URL: 'http://localhost:3000',
    });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Newer Supabase projects issue `sb_secret_...` keys (often placed in
// SUPABASE_SECRET_KEY), while legacy projects use a `service_role` JWT
// in SUPABASE_SERVICE_KEY. If SUPABASE_SERVICE_KEY is blank or was set
// to a bare UUID (e.g. project/JWT ID) while SUPABASE_SECRET_KEY is set,
// prefer SUPABASE_SECRET_KEY so Supabase auth works instead of 401ing.
const resolvedSupabaseKey =
  env.SUPABASE_SECRET_KEY && (!env.SUPABASE_SERVICE_KEY || UUID_RE.test(env.SUPABASE_SERVICE_KEY))
    ? env.SUPABASE_SECRET_KEY
    : env.SUPABASE_SERVICE_KEY;

function defaultSpeakerForModel(model: string): string {
  const m = model.trim().toLowerCase();
  if (m.startsWith('bulbul:v4')) return 'ishita_enhi_companion';
  if (m.startsWith('bulbul:v3')) return 'shubh';
  return 'meera';
}

export const config = {
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  apiKey: env.API_KEY,
  /** Which providers have a key configured — /health reports this. */
  providers: {
    sarvam: env.SARVAM_API_KEY.length > 0,
    gemini: env.GEMINI_API_KEY.length > 0,
    exotel:
      env.EXOTEL_SID.length > 0 &&
      env.EXOTEL_TOKEN.length > 0 &&
      env.EXOTEL_CALLER_ID.length > 0 &&
      env.EXOTEL_APP_ID.length > 0,
    supabase: env.SUPABASE_URL.length > 0 && resolvedSupabaseKey.length > 0,
  },
  sarvamApiKey: env.SARVAM_API_KEY,
  geminiApiKey: env.GEMINI_API_KEY,
  sarvamSttModel: env.SARVAM_STT_MODEL,
  sarvamTtsModel: env.SARVAM_TTS_MODEL,
  sarvamTtsSpeaker: env.SARVAM_TTS_SPEAKER || defaultSpeakerForModel(env.SARVAM_TTS_MODEL),
  geminiModel: env.GEMINI_MODEL,
  sarvamSttLanguage: env.SARVAM_STT_LANGUAGE,
  exotelSid: env.EXOTEL_SID,
  exotelApiKey: env.EXOTEL_API_KEY || env.EXOTEL_SID,
  exotelToken: env.EXOTEL_TOKEN,
  exotelSubdomain: env.EXOTEL_SUBDOMAIN,
  exotelCallerId: env.EXOTEL_CALLER_ID,
  exotelAppId: env.EXOTEL_APP_ID,
  exotelBotId: env.EXOTEL_BOT_ID,
  exotelFlowUrl: env.EXOTEL_FLOW_URL.trim(),
  supabaseUrl: env.SUPABASE_URL,
  supabaseServiceKey: resolvedSupabaseKey,
  baseUrl: env.BASE_URL.replace(/\/+$/, ''),
  logLevel: env.LOG_LEVEL,
} as const;

export type Config = typeof config;

/**
 * Masks a phone number, keeping first 3 and last 2 digits.
 * Example: "9876543210" → "987*****10"
 */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 5) return '*'.repeat(digits.length);
  const prefix = digits.slice(0, 3);
  const suffix = digits.slice(-2);
  const masked = '*'.repeat(digits.length - 5);
  return prefix + masked + suffix;
}
