/**
 * Language handling for HelloHelp calls.
 *
 * One place for the three language questions the voice pipeline asks:
 *  - what language did the caller just speak? (transcript heuristic)
 *  - what language code should STT / TTS be given? (provider codes)
 *  - is the detected language certain enough to trust? (ask-once rule)
 *
 * Session languages are short codes: 'hi' | 'hinglish' | 'en'.
 * Hindi and Hinglish are the same family for speech: both are spoken
 * with the hi-IN voice / STT language on the current Sarvam models.
 * Bhojpuri- and Maithili-influenced Hindi are Roman-script Hindi-family
 * speech, so they resolve to 'hinglish', never to 'unknown'.
 */

export type SessionLanguage = 'hi' | 'hinglish' | 'en';
export type DetectedLanguage = SessionLanguage | 'unknown';

// ─── Word lists ─────────────────────────────────────────────────────────────

/** Common Roman-script Hindi / Hinglish words. */
const HINGLISH_WORDS = new Set([
  'aap', 'aapka', 'aapki', 'acha', 'accha', 'aaj', 'aur', 'baat', 'batao',
  'bataiye', 'bol', 'boliye', 'bhai', 'chahiye', 'dawai', 'dawaai', 'dobara',
  'haan', 'ha', 'hai', 'hain', 'ham', 'hum', 'ji', 'ka', 'kab', 'kahan',
  'kaise', 'kal', 'kar', 'karo', 'karna', 'ke', 'ki', 'ko', 'kya', 'kaisa',
  'kuch', 'main', 'mein', 'mera', 'meri', 'mere', 'mujhe', 'nahi', 'na',
  'namaste', 'par', 'phir', 'se', 'samajh', 'suniye', 'suno', 'theek',
  'tum', 'tu', 'woh', 'yeh', 'yaad', 'zara',
]);

/**
 * Bhojpuri- and Maithili-influenced Hindi words (Roman script).
 * These speakers are speaking Hindi-family speech with regional words;
 * treat them as 'hinglish' so the call is never rejected as "unknown".
 */
const REGIONAL_WORDS = new Set([
  // Bhojpuri
  'hamar', 'hamra', 'tohar', 'tohra', 'ba', 'baani', 'bani', 'kahe', 'kawan',
  'rahal', 'raua', 'e', 'ke', 'howe', 'kail', 'aapan', 'kaha', 'khaye',
  'khaaye', 'lewe', 'jaai', 'aai', 'jaat', 'bha', 'na', 'ta', 'toh',
  // Maithili
  'aham', 'tora', 'aichh', 'chhai', 'aait', 'kail', 'gel', 'aayal',
]);

// ─── Detection ──────────────────────────────────────────────────────────────

/**
 * Detects the language of a transcript.
 *  - Devanagari script (more than 3 characters) → 'hi'
 *  - 2+ Hindi-family words, or 1 in a short utterance → 'hinglish'
 *  - Latin letters with no Hindi-family words → 'en'
 *  - Empty / no signal → 'unknown' (caller must be asked, not guessed)
 */
export function detectLanguageFromTranscript(text: string): DetectedLanguage {
  const trimmed = text.trim();
  if (!trimmed) return 'unknown';

  const devanagariCount = (trimmed.match(/[\u0900-\u097F]/g) || []).length;
  if (devanagariCount > 3) return 'hi';

  const words = trimmed
    .toLowerCase()
    .split(/[^a-z\u0900-\u097F]+/)
    .filter(Boolean);

  let hindiFamilyWords = 0;
  for (const word of words) {
    if (HINGLISH_WORDS.has(word) || REGIONAL_WORDS.has(word)) {
      hindiFamilyWords += 1;
    }
  }

  if (hindiFamilyWords >= 2) return 'hinglish';
  if (hindiFamilyWords === 1 && words.length <= 3) return 'hinglish';
  if (/[a-z]/i.test(trimmed)) return 'en';
  return 'unknown';
}

/**
 * Normalises a language code returned by Sarvam STT ('hi-IN', 'hi', ...)
 * to a session language code. Unknown / empty codes → 'unknown'.
 */
export function normalizeSttLanguage(code: string): DetectedLanguage {
  const lower = code.trim().toLowerCase();
  if (!lower) return 'unknown';
  if (lower === 'hinglish' || lower === 'hi-latn' || lower === 'hi-in-latn') {
    return 'hinglish';
  }
  if (lower.startsWith('hi')) return 'hi';
  if (lower.startsWith('en')) return 'en';
  return 'unknown';
}

/** 'hi' and 'hinglish' are one family for speech purposes. */
export function languageFamily(language: DetectedLanguage): 'hi' | 'en' | 'unknown' {
  if (language === 'hi' || language === 'hinglish') return 'hi';
  if (language === 'en') return 'en';
  return 'unknown';
}

// ─── Provider language codes ────────────────────────────────────────────────

/**
 * Maps a session language to the Sarvam TTS language code.
 * Hindi and Hinglish both use the hi-IN voice; anything else defaults
 * to hi-IN, because this assistant is Hindi-first for elderly callers.
 */
export function resolveTtsLanguageCode(language: string): 'hi-IN' | 'en-IN' {
  return language === 'en' ? 'en-IN' : 'hi-IN';
}

/**
 * Resolves the language_code to send to Sarvam STT.
 *  - A known session language is the best hint: the caller already told
 *    us what they speak, so use it (hinglish → hi-IN on the v2 model).
 *  - Otherwise the configured default (SARVAM_STT_LANGUAGE, 'hi-IN').
 *  - 'auto' means "let the model detect": only Saaras v4 supports it.
 *    On older models it falls back to 'hi-IN' instead of failing the call.
 */
export function resolveSttLanguageCode(
  configLanguage: string,
  sttModel: string,
  sessionLanguage?: string
): string {
  if (sessionLanguage === 'en') return 'en-IN';
  if (sessionLanguage === 'hi' || sessionLanguage === 'hinglish') return 'hi-IN';

  const configured = configLanguage.trim();
  if (configured.toLowerCase() === 'auto') {
    return sttModel.trim().toLowerCase().startsWith('saaras:v4') ? 'auto' : 'hi-IN';
  }
  return configured || 'hi-IN';
}

/**
 * Resolves the session language for a call from one good turn.
 * STT's reported language wins when it is known; the transcript
 * heuristic is the fallback. The language counts as confirmed when
 * STT reported it confidently (confidence >= 0.6) or the transcript
 * was Devanagari Hindi — a signal too strong to doubt. Otherwise the
 * language is stored but unconfirmed, so the caller may be asked once.
 */
export function resolveCallLanguage(
  current: SessionLanguage,
  sttLanguage: DetectedLanguage,
  sttConfidence: number,
  transcriptLanguage: DetectedLanguage
): { language: SessionLanguage; confirmed: boolean } {
  let language: SessionLanguage = current;
  if (sttLanguage !== 'unknown') {
    language = sttLanguage;
  } else if (transcriptLanguage !== 'unknown') {
    language = transcriptLanguage;
  }
  const confirmed =
    (sttLanguage !== 'unknown' && sttConfidence >= 0.6) ||
    transcriptLanguage === 'hi';
  return { language, confirmed };
}

// ─── Uncertainty ────────────────────────────────────────────────────────────

/**
 * True when the detected language should not be trusted yet: low STT
 * confidence, no signal in the transcript, or STT and transcript
 * disagreeing across language families (hi-family vs English).
 * The caller is asked once in that case — see voiceHandler.
 */
export function isLanguageUncertain(
  sttConfidence: number,
  sttLanguage: DetectedLanguage,
  transcriptLanguage: DetectedLanguage
): boolean {
  if (sttConfidence < 0.75) return true;
  if (transcriptLanguage === 'unknown') return true;
  const sttFamily = languageFamily(sttLanguage);
  const transcriptFamily = languageFamily(transcriptLanguage);
  if (sttFamily !== 'unknown' && transcriptFamily !== 'unknown' && sttFamily !== transcriptFamily) {
    return true;
  }
  return false;
}

/**
 * Interprets a direct answer to "Hindi ya English?" — returns the
 * chosen session language, or null when the answer does not say.
 */
export function interpretLanguageAnswer(text: string): SessionLanguage | null {
  const lower = text.toLowerCase();
  if (
    lower.includes('hindi') ||
    lower.includes('हिंदी') ||
    lower.includes('हिन्दी')
  ) {
    return 'hi';
  }
  if (lower.includes('english')) return 'en';
  // Otherwise trust the language the answer itself was spoken in:
  // "haan" → hinglish, "yes please" → en, silence → null.
  const detected = detectLanguageFromTranscript(text);
  return detected === 'unknown' ? null : detected;
}
