/**
 * Clarification escalation for unclear speech.
 *
 * The assistant never assumes unclear speech is the caller's mistake.
 * It asks again, with escalating help, up to three times:
 *  1. ask to repeat
 *  2. ask to speak slowly, phone closer
 *  3. offer human help
 * After the third failed attempt it offers to connect human support /
 * a trusted family member. If the caller accepts and no contact is
 * configured, it says so honestly and ends politely — it never
 * invents a contact and never pretends the issue was resolved.
 * Trusted contacts themselves are Phase 3.
 */

import { isAffirmative, isNegative } from '../reminders/parser';

export const MAX_CLARIFY_ATTEMPTS = 3;

export const CLARIFICATION_PROMPT_1 =
  'Maaf kijiye, mujhe theek se sunai nahi diya. Dobara boliye?';
export const CLARIFICATION_PROMPT_2 =
  'Thoda dheere aur phone paas rakhkar boliye.';
export const ESCALATION_PROMPT =
  'Maaf kijiye, main aapko theek se samajh nahi pa raha hoon. Kya main kisi parivar wale ya madad ke liye kisi ko jod dun? Haan ya na boliye.';
export const NO_CONTACT_MESSAGE =
  'Maaf kijiye, abhi kisi parivar wale ka number set nahi hai. Aap thodi der baad phir call kijiye.';
export const ESCALATION_DECLINED_MESSAGE =
  'Koi baat nahi, aap aaraam se boliye. Main sun raha hoon.';
// After the 112 advice, an emergency also gets the human-help
// offer — but the AI chat does not resume after it (see
// voiceHandler: a decline or an unclear answer ends the call).
export const EMERGENCY_OFFER_PROMPT =
  'Kya main kisi parivar wale ko jod dun? Haan ya na boliye.';
export const TRANSFER_CONNECTING_HI =
  'Theek hai, main aapko madad ke liye jod raha hoon. Line par rahiye.';
export const TRANSFER_CONNECTING_EN =
  'Okay, connecting you to help now. Please stay on the line.';
export function transferConnectingMessage(language: string): string {
  return language === 'en' ? TRANSFER_CONNECTING_EN : TRANSFER_CONNECTING_HI;
}
export function contactCalledMessage(name: string, language: string): string {
  if (language === 'en') {
    return `Okay, I have called ${name}. They will call you back soon.`;
  }
  return `Theek hai, maine ${name} ko call kar diya hai. Woh aapko jald call karenge.`;
}

/**
 * Prompt for a clarification attempt (1-based). Attempts 1–2 are
 * repeat prompts; attempt 3 is the human-help offer. Beyond that
 * there is no prompt — the caller has already been offered help.
 */
export function getClarificationPrompt(attempt: number): string | null {
  if (attempt === 1) return CLARIFICATION_PROMPT_1;
  if (attempt === 2) return CLARIFICATION_PROMPT_2;
  if (attempt >= 3) return ESCALATION_PROMPT;
  return null;
}

/** True once the caller has failed to be understood MAX_CLARIFY_ATTEMPTS times. */
export function shouldEscalate(attempt: number): boolean {
  return attempt >= MAX_CLARIFY_ATTEMPTS;
}

export type EscalationAnswer = 'accept' | 'decline' | 'unclear';

/**
 * Interprets the caller's answer to the human-help offer.
 * 'haan' / 'yes' → accept; 'nahi' / 'no' → decline; anything else
 * (including a fresh question) → unclear, and the turn is then
 * treated as a new question.
 */
export function interpretEscalationAnswer(text: string): EscalationAnswer {
  if (isAffirmative(text)) return 'accept';
  if (isNegative(text)) return 'decline';
  return 'unclear';
}
