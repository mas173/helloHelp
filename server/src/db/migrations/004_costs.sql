-- Phase 5: per-call cost logging + caller phone on calls.
--
-- calls gains phone_masked (the /api/calls list never showed a
-- phone number before, so the dashboard phone column was always
-- "Unknown"), the measured usage (STT seconds, TTS characters,
-- Gemini input/output tokens) and the estimated AI cost in INR
-- (see server/src/pipeline/cost.ts for the rates). Exotel call
-- charges are NOT in cost_inr — they are billed separately.
-- transcript_turns is left in place for old rows; new rows store
-- an empty array (Phase 5 privacy), and the retention job clears
-- old transcripts after 7 days and deletes calls after 90 days.

ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone_masked TEXT;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS stt_seconds NUMERIC;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS tts_chars INTEGER;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS gemini_input_tokens INTEGER;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS gemini_output_tokens INTEGER;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS cost_inr NUMERIC(10, 2);

CREATE INDEX IF NOT EXISTS idx_calls_started_at ON calls(started_at);
