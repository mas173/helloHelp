// List and cancel reminders by voice (Phase 4).
//
// A caller can ask what reminders they have ("meri yaadein batao")
// and cancel one ("dawai wali yaad cancel karo"). Everything is
// scoped to the caller's masked phone number — a caller can never
// list or cancel another user's reminders.
//
// Matching is deliberately simple and spoken out loud: cancel by
// time ("raat 8 baje wali"), by task words ("dawai wali"), or both.
// If several reminders match, the caller is asked which one; if
// none match, the assistant says so honestly instead of guessing.

import { supabase, type Reminder } from '../db/client';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// ─── IST time helpers ─────────────────────────────────────────────────────────

/** Hour (0–23) of a UTC timestamp, in IST. */
export function istHourOf(utcIso: string): number {
  const ist = new Date(new Date(utcIso).getTime() + IST_OFFSET_MS);
  return ist.getUTCHours();
}

/** Formats a UTC timestamp as an IST clock time, e.g. "8:00 PM". */
export function formatIstTime(utcIso: string): string {
  const ist = new Date(new Date(utcIso).getTime() + IST_OFFSET_MS);
  let hour = ist.getUTCHours();
  const minutes = ist.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  if (hour === 0) hour = 12;
  if (hour > 12) hour -= 12;
  const mm = minutes.toString().padStart(2, '0');
  return `${hour}:${mm} ${period}`;
}

// ─── Cancel-target extraction (pure) ──────────────────────────────────────────

export interface CancelTarget {
  /** 24-hour IST hour, or null when no time was named. */
  hour24: number | null;
  /** Task words left after stripping cancel/time words, or []. */
  taskWords: string[];
}

const CANCEL_WORDS = [
  'cancel', 'hatao', 'hatado', 'hata do', 'band karo', 'khatm karo',
  'reminder', 'reminders', 'yaad', 'yaadein', 'walla', 'wali', 'wala',
  'meri', 'mera', 'mere', 'please', 'kripya', 'ko', 'ka', 'ki', 'ke',
  'कैंसल', 'हटाओ', 'हटा', 'दो', 'रद्द', 'करो', 'रिमाइंडर', 'याद', 'यादें', 'वाली', 'वाला', 'मेरा', 'मेरी',
];

const PERIOD_WORDS: Array<{ words: string[]; pm: boolean }> = [
  { words: ['raat', 'shaam', 'sham', 'dopahar', 'रात', 'शाम', 'दोपहर'], pm: true },
  { words: ['subah', 'savera', 'सुबह', 'सवेरा'], pm: false },
];

/**
 * Pulls a cancel target out of a transcript like
 * "dawai wali yaad cancel karo" or "raat 8 baje wali reminder hatao".
 * Returns the named IST hour (24h) and the remaining task words.
 * Either part may be empty — cancel works by time OR by text.
 */
export function extractCancelTarget(transcript: string): CancelTarget {
  const lower = transcript.toLowerCase();
  let hour24: number | null = null;

  // "8 baje", "8:30 baje", "raat 8 baje", "subah 9:30", "रात 8 बजे"
  const timeMatch = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(?:baje|baja|बजे)?/);
  if (timeMatch) {
    let hour = parseInt(timeMatch[1], 10);
    if (hour >= 1 && hour <= 12) {
      const isPm = PERIOD_WORDS[0].words.some((w) => lower.includes(w));
      const isAm = PERIOD_WORDS[1].words.some((w) => lower.includes(w));
      if (isPm && hour !== 12) hour += 12;
      if (isAm && hour === 12) hour = 0;
      hour24 = hour;
    }
  }

  const words = lower
    .split(/[^a-z\u0900-\u097F]+/)
    .filter(Boolean)
    .filter((w) => !CANCEL_WORDS.includes(w))
    .filter((w) => !/^\d+$/.test(w))
    .filter((w) => w !== 'baje' && w !== 'baja' && w !== 'बजे')
    .filter((w) => !PERIOD_WORDS.flatMap((p) => p.words).includes(w));

  return { hour24, taskWords: words };
}

/**
 * Matches pending reminders against a cancel request, by IST time
 * or by task words. When the caller names both a time and a task,
 * both must match — cancelling the wrong reminder (the 2 pm dawai
 * when they said 8 pm) is worse than asking. With only one part
 * named, that part alone is enough. Returns every match, so the
 * caller can be asked to choose when there is more than one.
 */
export function matchRemindersForCancel(
  reminders: Reminder[],
  transcript: string
): Reminder[] {
  const target = extractCancelTarget(transcript);
  if (target.hour24 === null && target.taskWords.length === 0) return [];
  return reminders.filter((r) => {
    const timeMatch =
      target.hour24 !== null && istHourOf(r.remind_at_utc) === target.hour24;
    const textMatch =
      target.taskWords.length > 0 &&
      target.taskWords.some((w) => r.task.toLowerCase().includes(w));
    if (target.hour24 !== null && target.taskWords.length > 0) {
      return timeMatch && textMatch;
    }
    return timeMatch || textMatch;
  });
}

/**
 * Interprets the caller's answer to "kaunsi wali cancel karun?" —
 * a number ("pehli", "1", "dusri", "2") or words naming one of the
 * matches. Returns the matched index, or null when unclear.
 */
export function interpretCancelSelection(
  transcript: string,
  matches: Reminder[]
): number | null {
  const lower = transcript.toLowerCase().trim();
  const numberWords: Array<[string[], number]> = [
    [['1', 'pehla', 'pehli', 'first', 'ek'], 0],
    [['2', 'dusra', 'dusri', 'second', 'do'], 1],
    [['3', 'teesra', 'teesri', 'third', 'teen'], 2],
    [['4', 'chautha', 'chauthi', 'fourth', 'chaar'], 3],
    [['5', 'paanchwa', 'paanchvi', 'fifth', 'paanch'], 4],
  ];
  for (const [words, idx] of numberWords) {
    if (idx < matches.length && words.some((w) => lower === w || lower.includes(w))) {
      return idx;
    }
  }
  // Name one of the matches by its task words.
  const named = matches.filter((m) =>
    m.task
      .toLowerCase()
      .split(/\s+/)
      .some((w) => w.length > 2 && lower.includes(w))
  );
  return named.length === 1 ? matches.indexOf(named[0]) : null;
}

// ─── Spoken list formatting (pure) ───────────────────────────────────────────

const MAX_READ_ALOUD = 5;

/** Reads pending reminders back, in the caller's language. */
export function formatReminderList(reminders: Reminder[], language: string): string {
  if (reminders.length === 0) {
    return language === 'en'
      ? 'You have no pending reminders.'
      : 'Aapka koi reminder nahi hai.';
  }
  const shown = reminders.slice(0, MAX_READ_ALOUD);
  const lines = shown.map((r, i) => {
    const time = formatIstTime(r.remind_at_utc);
    const repeat =
      r.repeat === 'daily' ? (language === 'en' ? ', every day' : ', roz') : '';
    return language === 'en'
      ? `${i + 1}. ${r.task}, at ${time}${repeat}.`
      : `${i + 1}. ${r.task}, ${time}${repeat}.`;
  });
  const intro =
    language === 'en'
      ? `You have ${reminders.length} reminder${reminders.length > 1 ? 's' : ''}: `
      : `Aapke ${reminders.length} reminder hain: `;
  const extra =
    reminders.length > MAX_READ_ALOUD
      ? language === 'en'
        ? ` And ${reminders.length - MAX_READ_ALOUD} more.`
        : ` Aur ${reminders.length - MAX_READ_ALOUD} aur hain.`
      : '';
  return intro + lines.join(' ') + extra;
}

// ─── DB access (thin; failures return [] / false — never crash a call) ──────

export async function listPendingReminders(phoneMasked: string): Promise<Reminder[]> {
  try {
    const { data, error } = await supabase
      .from('reminders')
      .select('*')
      .eq('phone_masked', phoneMasked)
      .eq('status', 'pending')
      .order('remind_at_utc', { ascending: true });
    if (error || !data) return [];
    return data as Reminder[];
  } catch {
    return [];
  }
}

/**
 * Cancels one pending reminder — but only the caller's own, and
 * only if it is still pending. Returns true only when a row was
 * actually cancelled.
 */
export async function cancelReminder(id: string, phoneMasked: string): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('reminders')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('phone_masked', phoneMasked)
      .eq('status', 'pending')
      .select('id');
    if (error || !data || data.length === 0) return false;
    return true;
  } catch {
    return false;
  }
}
