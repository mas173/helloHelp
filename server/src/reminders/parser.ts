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
export function istToUtc(timeIst: string, dateStr?: string): Date {
  let hours = 0;
  let minutes = 0;

  const time12h = timeIst.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  const time24h = timeIst.match(/^(\d{1,2}):(\d{2})$/);

  if (time12h) {
    hours = parseInt(time12h[1], 10);
    minutes = parseInt(time12h[2], 10);
    const period = time12h[3].toUpperCase();
    if (period === 'AM') {
      if (hours === 12) hours = 0;
    } else {
      if (hours !== 12) hours += 12;
    }
  } else if (time24h) {
    hours = parseInt(time24h[1], 10);
    minutes = parseInt(time24h[2], 10);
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
  if (language === 'en') {
    const repeatStr =
      repeat === 'daily' ? ' every day' : repeat === 'weekly' ? ' every week' : '';
    return `Should I set a reminder for "${task}" at ${timeIst}${repeatStr}? Please say yes or no.`;
  }

  // Hindi
  const repeatStr =
    repeat === 'daily' ? ' roz' : repeat === 'weekly' ? ' har hafte' : '';
  return `${timeIst} baje "${task}" ka reminder${repeatStr} set kar dun? Haan ya na boliye.`;
}

// ─── Reminder confirmation ──────────────────────────────────────────────────

/**
 * Interprets the caller's answer to a reminder confirmation
 * ("8 baje dawai? Haan ya na boliye").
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
  'haan', 'ha', 'yes', 'theek hai', 'kar do', 'bilkul', 'ok', 'okay', 'sure', 'ji haan',
];

const NEGATIVES = [
  'nahi', 'na', 'no', 'mat karo', 'cancel', 'rehne do',
];

/** Returns true if the text contains an affirmative response. */
export function isAffirmative(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return AFFIRMATIVES.some((word) => lower === word || lower.startsWith(word + ' ') || lower.includes(' ' + word));
}

/** Returns true if the text contains a negative response. */
export function isNegative(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return NEGATIVES.some((word) => lower === word || lower.startsWith(word + ' ') || lower.includes(' ' + word));
}
