export type SafetyAction = 'emergency' | 'otp_warning' | 'scam_warning' | 'medicine_disclaimer' | 'pass';

export interface SafetyResult {
  action: SafetyAction;
  reason?: string;
  response?: string;
}

// ─── Keyword patterns ─────────────────────────────────────────────────────────

const EMERGENCY_PATTERNS = [
  /seene\s*mein\s*dard/i,
  /chest\s+pain/i,
  /heart\s+attack/i,
  /dil\s+ka\s+dard/i,
  /dil\s+ka\s+dora/i,
  /saans\s+nahi/i,
  /breathe\s+nahi/i,
  /unconscious/i,
  /behosh/i,
  /stroke/i,
  /ambulance/i,
  /\bemergency\b/i,
  /gir\s+gaye/i,
  /khoon\s+aa\s+raha/i,
];

const OTP_PATTERNS = [
  /\botp\b/i,
  /one.?time.?password/i,
  /verification\s+code/i,
];

const SCAM_PATTERNS = [
  /kyc.*expire/i,
  /expire.*kyc/i,
  /kyc.*link/i,
  /link.*dabao/i,
  /link\s+click/i,
  /click.*link/i,
  /account\s+band/i,
  /account\s+block/i,
  /bank.*block/i,
  /block.*bank/i,
  /lottery/i,
  /prize\s+mila/i,
  /emi\s+refund/i,
  /cashback.*link/i,
  /verify\s+karo/i,
  /suspend/i,
  /\bkyc\b/i,
];

const MEDICINE_PATTERNS = [
  /kitni\s+dawai/i,
  /kitni\s+tablet/i,
  /dawai.*dose/i,
  /dose.*dawai/i,
  /medicine\s+dose/i,
  /how\s+many\s+tablets/i,
  /how\s+much\s+medicine/i,
  /kitni\s+baar\s+dawai/i,
  /dawai\s+kab\s+leni/i,
  /dawai\s+kitni/i,
  /dawai\s+leni\s+chahiye/i,
  /tablet\s+leni\s+chahiye/i,
];

/**
 * Whether the call ends after this safety action. Only an
 * emergency ends the call (after the 112 advice and the human-help
 * offer, Phase 3). OTP / scam warnings stop that topic — the
 * warning is spoken and the turn never reaches the LLM, so the
 * assistant can never ask for or repeat an OTP — but they do not
 * end the call, because the keyword patterns are broad and a false
 * positive (e.g. "KYC kya hota hai?") must not hang up on a caller.
 */
export function shouldEndCallAfterSafety(action: SafetyAction): boolean {
  return action === 'emergency';
}

// ─── Safety check ─────────────────────────────────────────────────────────────

/**
 * Checks a user transcript/query for safety concerns.
 * Priority order: emergency > otp_warning > scam_warning > medicine_disclaimer > pass
 */
export function checkSafety(text: string): SafetyResult {
  // 1. Emergency (highest priority)
  if (EMERGENCY_PATTERNS.some((p) => p.test(text))) {
    return {
      action: 'emergency',
      reason: 'Emergency symptom detected',
      response: 'Abhi 112 par call kijiye. Yeh ek emergency hai.',
    };
  }

  // 2. OTP sharing warning
  if (OTP_PATTERNS.some((p) => p.test(text))) {
    return {
      action: 'otp_warning',
      reason: 'OTP detected in conversation',
      response: 'Rukiye! OTP kisi ko mat batayiye — na bank ko, na sarkar ko, na kisi ko bhi.',
    };
  }

  // 3. Scam / fraud warning
  if (SCAM_PATTERNS.some((p) => p.test(text))) {
    return {
      action: 'scam_warning',
      reason: 'Potential scam pattern detected',
      response: 'Yeh ek dhokha ho sakta hai! Link mat dabaiye aur phone rakh dijiye.',
    };
  }

  // 4. Medicine dosage advice (requires disclaimer)
  if (MEDICINE_PATTERNS.some((p) => p.test(text))) {
    return {
      action: 'medicine_disclaimer',
      reason: 'Medicine dosage query detected',
      response: 'Doctor ya pharmacist se zaroor poochh lijiye dawai ke baare mein.',
    };
  }

  // 5. All clear
  return { action: 'pass' };
}
