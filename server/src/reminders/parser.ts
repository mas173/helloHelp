import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { config } from '../config';

export interface ReminderExtraction {
  task: string;
  timeIst: string;
  repeat: 'none' | 'daily' | 'weekly';
}

// ─── IST to UTC conversion ────────────────────────────────────────────────────

/**
 * Converts an IST time string to a UTC Date object.
 * - Accepts 24h format "HH:MM" or 12h format "h:mm AM/PM"
 * - If no dateStr, assumes today in IST; if the time has already passed today, uses tomorrow
 * - IST = UTC+5:30
 */
export function normalizeTimeIst(raw: string): string {
  return raw
    .trim()
    .replace(/\s*IST$/i, '')
    .replace(/(\d{1,2})\.(\d{2})/, '$1:$2')
    .replace(/^(\d{1,2}):(\d{2}):\d{2}(\s*(?:AM|PM))?$/i, '$1:$2$3')
    .replace(/^(\d{1,2})\s*(AM|PM)$/i, '$1:00 $2')
    .trim();
}

/**
 * Formats an IST time string for natural spoken output (e.g. "20:00" -> "8:00 PM").
 */
export function formatTimeForSpeech(timeIst: string): string {
  const normalized = normalizeTimeIst(timeIst);
  const m24 = normalized.match(/^(\d{1,2}):(\d{2})$/);
  if (!m24) return normalized;
  let hour = parseInt(m24[1], 10);
  const minutes = m24[2];
  if (hour > 23) return normalized;
  const period = hour >= 12 ? 'PM' : 'AM';
  if (hour === 0) hour = 12;
  else if (hour > 12) hour -= 12;
  return `${hour}:${minutes} ${period}`;
}

export function istToUtc(timeIst: string, dateStr?: string): Date {
  let hours = 0;
  let minutes = 0;

  const cleaned = normalizeTimeIst(timeIst);
  const time12h = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  const time24h = cleaned.match(/^(\d{1,2}):(\d{2})$/);

  if (time12h) {
    hours = parseInt(time12h[1], 10);
    minutes = parseInt(time12h[2], 10);
    if (hours < 1 || hours > 12 || minutes > 59) {
      throw new Error(`Invalid time format: ${timeIst}`);
    }
    const period = time12h[3].toUpperCase();
    if (period === 'AM') {
      if (hours === 12) hours = 0;
    } else {
      if (hours !== 12) hours += 12;
    }
  } else if (time24h) {
    hours = parseInt(time24h[1], 10);
    minutes = parseInt(time24h[2], 10);
    if (hours > 23 || minutes > 59) {
      throw new Error(`Invalid time format: ${timeIst}`);
    }
  } else {
    throw new Error(`Invalid time format: ${timeIst}`);
  }

  // Build a Date in IST
  let baseDate: Date;
  if (dateStr) {
    // Parse given date string as IST date
    const [year, month, day] = dateStr.split('-').map(Number);
    // Create the date at the given IST time, then subtract 5:30 for UTC
    baseDate = new Date(Date.UTC(year, month - 1, day, hours, minutes) - (5 * 60 + 30) * 60000);
    return baseDate;
  }

  // No date given: use today's date in IST
  const nowUtc = new Date();
  // Current IST time offset from UTC in ms: +5:30
  const istOffsetMs = (5 * 60 + 30) * 60000;
  const nowIst = new Date(nowUtc.getTime() + istOffsetMs);

  // Build a candidate date in IST for today
  const istYear = nowIst.getUTCFullYear();
  const istMonth = nowIst.getUTCMonth();
  const istDay = nowIst.getUTCDate();

  // Candidate UTC date = IST date components at given time, minus 5:30
  let candidateUtc = new Date(Date.UTC(istYear, istMonth, istDay, hours, minutes) - istOffsetMs);

  // If this time has already passed (>= now), use tomorrow
  if (candidateUtc <= nowUtc) {
    candidateUtc = new Date(candidateUtc.getTime() + 24 * 60 * 60 * 1000);
  }

  return candidateUtc;
}

// ─── Gemini Function Calling ──────────────────────────────────────────────────

const genAI = new GoogleGenerativeAI(config.geminiApiKey);

const extractReminderFunctionSpec = {
  name: 'extract_reminder_details',
  description: 'Extract reminder details from a conversation transcript.',
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      task: {
        type: SchemaType.STRING,
        description: 'The task or activity the user wants to be reminded about (e.g., "take medicine", "drink water").',
      },
      time_12h: {
        type: SchemaType.STRING,
        description: 'The time in 12-hour format with AM/PM, e.g. "8:00 PM" or "9:30 AM".',
      },
      date: {
        type: SchemaType.STRING,
        description: 'Optional date in YYYY-MM-DD format if the user specified a date. Leave out if no date mentioned.',
      },
      repeat: {
        type: SchemaType.STRING,
        enum: ['none', 'daily', 'weekly'],
        description: 'Whether the reminder should repeat. Default is "none".',
      },
    },
    required: ['task', 'time_12h', 'repeat'],
  },
};

/**
 * Uses Gemini Flash function calling to extract reminder details from conversational text.
 * Returns null if no clear reminder request is found.
 */
export async function extractReminder(
  transcript: string,
  callId: string
): Promise<ReminderExtraction | null> {
  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
    tools: [{ functionDeclarations: [extractReminderFunctionSpec] }],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' as any } },
  });

  const prompt = `You are a reminder extraction assistant for an elderly-care voice assistant.
Analyze the following conversation transcript and extract any reminder request.
If no clear reminder is requested, do not call any function.

Transcript:
${transcript}`;

  try {
    const result = await model.generateContent(prompt);
    const response = result.response;
    const candidates = response.candidates;

    if (!candidates || candidates.length === 0) return null;

    const parts = candidates[0].content?.parts;
    if (!parts) return null;

    for (const part of parts) {
      if (part.functionCall && part.functionCall.name === 'extract_reminder_details') {
        const args = part.functionCall.args as {
          task: string;
          time_12h: string;
          date?: string;
          repeat: 'none' | 'daily' | 'weekly';
        };

        // Convert to UTC for storage, but return IST string for display
        return {
          task: args.task,
          timeIst: args.time_12h,
          repeat: args.repeat ?? 'none',
        };
      }
    }

    return null;
  } catch (err) {
    console.error(`[${callId}] extractReminder error:`, err);
    return null;
  }
}

// ─── Deterministic Fallback Reminder Parser ──────────────────────────────────

/**
 * Fallback reminder extractor when the caller explicitly asks for a reminder
 * with a clock time or relative offset (e.g. "in 5 minutes", "raat 8 baje",
 * "8:30 PM") in English, Hinglish, or Devanagari Hindi.
 */
export function parseReminderFromText(
  transcript: string,
  nowUtc: Date = new Date()
): ReminderExtraction | null {
  const lower = transcript.toLowerCase().trim();
  if (!lower) return null;

  const repeat: ReminderExtraction['repeat'] =
    /\b(daily|every\s*day|roz|har\s*roz|rozana)\b|रोज़|रोज|प्रतिदिन/i.test(lower)
      ? 'daily'
      : /\b(weekly|every\s*week|har\s*hafte)\b|हर\s*हफ्ते|साप्ताहिक/i.test(lower)
        ? 'weekly'
        : 'none';

  const istOffsetMs = (5 * 60 + 30) * 60000;
  let timeIst: string | null = null;

  // 1. Relative time: "in 5 minutes" / "5 minute baad" / "5 मिनट बाद" / "in 1 hour"
  const relMatch = lower.match(
    /(?:in\s+)?(\d{1,3})\s*(minutes?|mins?|मिनट|hours?|hrs?|घंटे|घंटा|घंटों)\s*(?:later|after|baad|mein|में|बाद)?/i
  );
  if (relMatch) {
    const qty = parseInt(relMatch[1], 10);
    const unit = relMatch[2].toLowerCase();
    const isHour = unit.startsWith('hour') || unit.startsWith('hr') || unit.includes('घंट');
    const deltaMs = qty * (isHour ? 60 : 1) * 60 * 1000;
    const targetIst = new Date(nowUtc.getTime() + deltaMs + istOffsetMs);
    const hh = String(targetIst.getUTCHours()).padStart(2, '0');
    const mm = String(targetIst.getUTCMinutes()).padStart(2, '0');
    timeIst = `${hh}:${mm}`;
  }

  // 2. Explicit 12h or Hindi clock time: "8 PM", "8:30 AM", "raat 8 baje", "शाम 6:30 बजे"
  if (!timeIst) {
    const amPmMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (amPmMatch) {
      let hour = parseInt(amPmMatch[1], 10);
      const min = parseInt(amPmMatch[2] ?? '0', 10);
      const period = amPmMatch[3].toUpperCase();
      if (hour >= 1 && hour <= 12 && min <= 59) {
        if (period === 'AM' && hour === 12) hour = 0;
        if (period === 'PM' && hour !== 12) hour += 12;
        timeIst = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      }
    }
  }

  if (!timeIst) {
    const hindiClock = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(?:baje|baja|बजे)/i);
    if (hindiClock) {
      let hour = parseInt(hindiClock[1], 10);
      const min = parseInt(hindiClock[2] ?? '0', 10);
      if (hour >= 0 && hour <= 23 && min <= 59) {
        const isPm = /(raat|shaam|sham|dopahar|evening|night|afternoon|रात|शाम|दोपहर)/i.test(lower);
        const isAm = /(subah|savera|morning|सुबह|सवेरा)/i.test(lower);
        if (hour >= 1 && hour <= 12) {
          if (isPm && hour !== 12) hour += 12;
          else if (isAm && hour === 12) hour = 0;
        }
        timeIst = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      }
    }
  }

  // 3. Explicit 24h HH:MM
  if (!timeIst) {
    const h24 = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (h24) {
      timeIst = `${h24[1].padStart(2, '0')}:${h24[2]}`;
    }
  }

  if (!timeIst) return null;

  // Clean up boilerplate words to extract a concise spoken task
  const task = transcript
    .replace(/(?:please|kripya|कृपया)/gi, '')
    .replace(/\b(?:remind\s+me\s+(?:to\s+|about\s+|for\s+)?|set\s+(?:a\s+)?reminder\s+(?:to\s+|for\s+|about\s+)?)\b/gi, '')
    .replace(/\b(?:aaj|kal|raat|shaam|sham|subah|savera|dopahar|roz|rozana|daily|weekly|every\s*day|every\s*week|har\s*roz|har\s*hafte|ka|ki|ke|ko|mein|baad)\b/gi, '')
    .replace(/(?:मुझे|मेरा|आज|कल|रात|शाम|सुबह|दोपहर|रोज़|रोज|को|का|की|के|में|बाद|याद\s*दिलाना|याद\s*दिला\s*देना|रिमाइंडर\s*लगा\s*दो|रिमाइंडर\s*सेट\s*कर\s*दो|रिमाइंडर)/g, '')
    .replace(/(?:yaad\s*dilana|yaad\s*dila\s*dena|reminder\s*set\s*kar\s*do|reminder\s*laga\s*do)/gi, '')
    .replace(/(?:in\s+)?\d{1,3}\s*(?:minutes?|mins?|मिनट|hours?|hrs?|घंटे|घंटा|घंटों)\s*(?:later|after|baad|mein|में|बाद)?/gi, '')
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
    .replace(/\d{1,2}(?::\d{2})?\s*(?:baje|baja|बजे)/gi, '')
    .replace(/\b(?:at|on|for|to)\b/gi, ' ')
    .replace(/[।.,!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    task: task.length >= 2 ? task : 'reminder',
    timeIst,
    repeat,
  };
}

// ─── Confirmation message ─────────────────────────────────────────────────────

/**
 * Formats a reminder confirmation message.
 * Returns Hindi by default, English if language is 'en'.
 */
export function formatReminderConfirmation(
  task: string,
  timeIst: string,
  repeat: string,
  language: string
): string {
  const spokenTime = formatTimeForSpeech(timeIst);
  if (language === 'en') {
    const repeatStr =
      repeat === 'daily' ? ' every day' : repeat === 'weekly' ? ' every week' : '';
    return `Should I set a reminder for "${task}" at ${spokenTime}${repeatStr}? Please say yes or no.`;
  }

  // Hindi (masculine/natural spoken phrasing)
  const repeatStr =
    repeat === 'daily' ? ' roz' : repeat === 'weekly' ? ' har hafte' : '';
  return `${spokenTime} baje "${task}" ka reminder${repeatStr} set kar doon? Haan ya na boliye.`;
}

// ─── Reminder confirmation ──────────────────────────────────────────────────

/**
 * Interprets the caller's answer to a reminder confirmation
 * ("8:00 PM baje dawai ka reminder set kar doon? Haan ya na boliye").
 * 'haan' / 'yes' → confirm and save; 'nahi' / 'no' → reject and
 * discard; anything else → unclear, and the confirmation is asked
 * again.
 */
export function confirmReminder(answer: string): 'confirm' | 'reject' | 'unclear' {
  if (isAffirmative(answer)) return 'confirm';
  if (isNegative(answer)) return 'reject';
  return 'unclear';
}

// ─── Affirmative / Negative detection ────────────────────────────────────────

const AFFIRMATIVES = [
  'haan', 'ha', 'han', 'yes', 'yeah', 'yup', 'yep', 'theek hai', 'thik hai',
  'kar do', 'kar dijiye', 'set kar do', 'bilkul', 'ok', 'okay', 'sure', 'ji haan', 'ji', 'sahi hai',
  'हाँ', 'हां', 'जी हाँ', 'जी हां', 'जी', 'ठीक है', 'कर दो', 'कर दीजिए', 'सेट कर दो', 'बिल्कुल', 'ओके', 'यस', 'सही है',
];

const NEGATIVES = [
  'nahi', 'nahin', 'na', 'no', 'nope', 'mat karo', 'cancel', 'rehne do', 'dont',
  'नहीं', 'ना', 'मत करो', 'मत कीजिए', 'रहने दो', 'कैंसल', 'रद्द',
];

function stripPunctuationForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[।.,!?;:'"()\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesAnyTokenOrPhrase(text: string, phrases: string[]): boolean {
  const clean = stripPunctuationForMatch(text);
  if (!clean) return false;
  return phrases.some((phrase) => {
    const p = phrase.toLowerCase();
    return (
      clean === p ||
      clean.startsWith(`${p} `) ||
      clean.endsWith(` ${p}`) ||
      clean.includes(` ${p} `)
    );
  });
}

/** Returns true if the text contains an affirmative response. */
export function isAffirmative(text: string): boolean {
  return matchesAnyTokenOrPhrase(text, AFFIRMATIVES);
}

/** Returns true if the text contains a negative response. */
export function isNegative(text: string): boolean {
  return matchesAnyTokenOrPhrase(text, NEGATIVES);
}
