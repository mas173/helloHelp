/**
 * Conversation intents recognised from a caller transcript.
 * Pure functions, so they are unit-testable without a WebSocket.
 *
 * Order matters in the voice handler: end > simplify > repeat.
 * "dobara samjhao" is a simplify request (explain again, simply),
 * not a plain repeat; "dobara batao" is a plain repeat.
 */

import type { Turn } from '../pipeline/llm';

export const END_KEYWORDS = ['bas', 'band karo', 'bye', 'goodbye', 'alvida'];
export const REPEAT_KEYWORDS = ['repeat', 'dobara batao', 'dobara', 'phir se'];
export const LIST_REMINDERS_KEYWORDS = [
  'yaadein batao',
  'yaad batao',
  'reminders kya hain',
  'reminder kya hain',
  'mere reminders',
  'meri reminders',
  'reminder list',
  'yaadein dikhao',
  'reminders dikhao',
  'kaun se reminders',
  'kaunse reminders',
  'reminders hain',
  'yaadein kya hain',
  'यादें बताओ',
  'रिमाइंडर बताओ',
  'मेरे रिमाइंडर',
  'रिमाइंडर लिस्ट',
  'कौन से रिमाइंडर',
  'रिमाइंडर हैं',
];
export const CANCEL_REMINDERS_KEYWORDS = [
  'cancel karo',
  'cancel kar do',
  'cancel',
  'hatao',
  'hatado',
  'hata do',
  'कैंसल करो',
  'कैंसल कर दो',
  'कैंसल',
  'हटाओ',
  'हटा दो',
  'रद्द करो',
  'रद्द',
];
export const SIMPLIFY_KEYWORDS = [
  'simple mein batao',
  'simple mein',
  'simple words',
  'in simple',
  'simplify',
  'aasaan bhasha mein',
  'aasaan bhasha',
  'aur aasaan',
  'samajh nahi aaya',
  'phir se samjhao',
  'dobara samjhao',
];

function containsAnyWord(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.some((w) => {
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match whole words/phrases so "basic" does not match "bas"
    const pattern = new RegExp(`(?:^|[^a-z0-9\\u0900-\\u097F])${escaped}(?:$|[^a-z0-9\\u0900-\\u097F])`, 'i');
    return pattern.test(lower);
  });
}

export function isEndRequest(text: string): boolean {
  return containsAnyWord(text, END_KEYWORDS);
}

export function isRepeatRequest(text: string): boolean {
  // A simplify request ("dobara samjhao") is not a plain repeat —
  // the handler rephrases instead of repeating verbatim.
  if (isSimplifyRequest(text)) return false;
  return containsAnyWord(text, REPEAT_KEYWORDS);
}

export function isSimplifyRequest(text: string): boolean {
  return containsAnyWord(text, SIMPLIFY_KEYWORDS);
}

/**
 * "meri yaadein batao" / "reminders kya hain" — the caller wants
 * their pending reminders read back. A create request
 * ("dawai yaad dilana") is not a list request.
 */
export function isListRemindersRequest(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes('dilana') || lower.includes('dila do') || lower.includes('set kar')) {
    return false;
  }
  return containsAnyWord(text, LIST_REMINDERS_KEYWORDS);
}

/**
 * "dawai wali yaad cancel karo" / "reminder cancel karo" — the
 * caller wants a reminder cancelled. Needs a cancel word plus a
 * reminder word (or a time), so a bare "cancel" as an answer to a
 * confirmation is not mistaken for it.
 */
export function isCancelReminderRequest(text: string): boolean {
  const lower = text.toLowerCase();
  const hasCancel = containsAnyWord(text, CANCEL_REMINDERS_KEYWORDS);
  if (!hasCancel) return false;
  return (
    lower.includes('reminder') ||
    lower.includes('yaad') ||
    lower.includes('रिमाइंडर') ||
    lower.includes('याद') ||
    /baje|baja|बजे|\d/.test(lower)
  );
}

/**
 * True when the caller is asking to set or create a reminder.
 */
export function isCreateReminderRequest(text: string): boolean {
  if (isListRemindersRequest(text) || isCancelReminderRequest(text)) return false;
  return /remind|reminder|yaad\s*dila|रिमाइंडर|याद\s*दिला/i.test(text);
}

/** The most recent model answer in the call history, if any. */
export function getLastModelAnswer(history: Turn[]): string | null {
  const last = [...history].reverse().find((t) => t.role === 'model');
  return last ? last.text : null;
}
