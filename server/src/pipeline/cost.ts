// Per-call cost estimation (Phase 5).
//
// These are estimates from the providers' published prices, not
// bills — the providers bill in their own units and the numbers
// here exist so a caregiver can see roughly what a call cost.
// Re-check the rates at deploy time; they change.
//
// - Sarvam Saaras STT: ₹0.49 / minute (sarvam.ai/api-pricing,
//   checked 22 Nov 2026).
// - Sarvam Bulbul TTS: ₹3 / 1,000 characters (Bulbul v3 rate in
//   the same price list; the code's default model is bulbul:v1,
//   whose rate is not published separately — the v3 rate is used
//   as the estimate and labelled as such in the dashboard).
// - Google Gemini Flash: $0.75 / $3.75 per 1M input / output
//   tokens through 31 Dec 2026, then $1.50 / $7.50 from
//   1 Jan 2027 (checked 25 Nov 2026; current Flash line is
//   Gemini 3.8). Converted to INR at USD_TO_INR below — a
//   fixed, documented estimate, not a live exchange rate.
// - Exotel call charges are not in this estimate: Exotel pricing
//   was not in the docs checked, so the dashboard total is
//   "AI cost", not "total call cost".

export const SARVAM_STT_INR_PER_MINUTE = 0.49;
export const SARVAM_TTS_INR_PER_1000_CHARS = 3;
export const GEMINI_USD_PER_1M_INPUT_TOKENS = 0.75;
export const GEMINI_USD_PER_1M_OUTPUT_TOKENS = 3.75;
/** Fixed estimate for converting Gemini's USD price to INR. */
export const USD_TO_INR = 88;

export interface CallUsage {
  /** Seconds of caller audio successfully transcribed. */
  sttSeconds: number;
  /** Characters sent to TTS and synthesised. */
  ttsChars: number;
  /** Gemini prompt tokens across the call. */
  geminiInputTokens: number;
  /** Gemini completion tokens across the call. */
  geminiOutputTokens: number;
}

export function emptyUsage(): CallUsage {
  return { sttSeconds: 0, ttsChars: 0, geminiInputTokens: 0, geminiOutputTokens: 0 };
}

export interface CallCost {
  sttInr: number;
  ttsInr: number;
  geminiInr: number;
  totalInr: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Estimate the AI cost of one call from its measured usage. */
export function estimateCost(usage: CallUsage): CallCost {
  const sttInr = round2((usage.sttSeconds / 60) * SARVAM_STT_INR_PER_MINUTE);
  const ttsInr = round2((usage.ttsChars / 1000) * SARVAM_TTS_INR_PER_1000_CHARS);
  const geminiUsd =
    (usage.geminiInputTokens / 1_000_000) * GEMINI_USD_PER_1M_INPUT_TOKENS +
    (usage.geminiOutputTokens / 1_000_000) * GEMINI_USD_PER_1M_OUTPUT_TOKENS;
  const geminiInr = round2(geminiUsd * USD_TO_INR);
  return { sttInr, ttsInr, geminiInr, totalInr: round2(sttInr + ttsInr + geminiInr) };
}

/** Format an INR amount for the dashboard, e.g. ₹2.45. */
export function formatInr(amount: number): string {
  return `₹${amount.toFixed(2)}`;
}

/** PCM bytes at the given sample rate → seconds of audio. */
export function pcmBytesToSeconds(bytes: number, sampleRateHz = 8000): number {
  return bytes / (sampleRateHz * 2);
}
