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
export const SIMPLIFY_KEYWORDS = [
  'simple mein batao',
  'aasaan bhasha mein',
  'aasaan',
  'simple',
  'samajh nahi aaya',
  'samajh nahi aaya',
  'phir se samjhao',
  'dobara samjhao',
  'aur aasaan',
];

function containsAnyWord(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.some((w) => lower.includes(w));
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

/** The most recent model answer in the call history, if any. */
export function getLastModelAnswer(history: Turn[]): string | null {
  const last = [...history].reverse().find((t) => t.role === 'model');
  return last ? last.text : null;
}
