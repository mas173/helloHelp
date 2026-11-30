// §7 API routes (Phase 1) — thin wrappers over the existing
// pipeline, so the dashboard / tests / future clients can drive a
// call without touching the WebSocket directly.
//
// These routes do NOT place a phone call and do NOT invent answers:
// - A real call arrives via Exotel: ECC calls GET /bots/hellohelp
//   and streams audio on /ws/voice/<token>. /call/incoming only
//   records that a call is expected and returns its callId.
// - /voice/respond calls Gemini via generateResponse (same as the
//   voice loop); /voice/transcribe calls Sarvam STT; /voice/speak
//   calls Sarvam TTS and returns raw 16-bit PCM at 8000 Hz, base64.
// - No transcript is returned by /voice/session — only masked
//   metadata, like /api/calls.
//
// All routes here sit behind the /api API-key middleware (index.ts).

import { Router, Request, Response } from 'express';
import { config, maskPhone } from '../config';
import logger from '../logger';
import { sessionManager } from '../ws/sessionManager';
import { transcribeAudio } from '../pipeline/stt';
import { synthesize } from '../pipeline/tts';
import { generateResponse, type Turn } from '../pipeline/llm';
import { checkSafety } from '../pipeline/safety';
import { detectLanguageFromTranscript } from '../pipeline/language';
import { decodeBase64Pcm } from '../ws/exotelProtocol';
import { normalizeExotelPhone, placeExotelCall } from '../reminders/outbound';
import { getOnlineRtcPeers } from '../ws/webrtcSignaling';

const router = Router();
const log = logger.child({ component: 'voice-api' });

// ─── Pure validators (exported for unit tests) ───────────────────────────────

type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function validateIncomingCall(body: unknown): Validation<{ from: string; to: string; callSid?: string }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const from = asNonEmptyString(b.from);
  const to = asNonEmptyString(b.to);
  if (!from) return { ok: false, error: 'from is required' };
  if (!to) return { ok: false, error: 'to is required' };
  const callSid = asNonEmptyString(b.callSid);
  return { ok: true, value: { from, to, ...(callSid ? { callSid } : {}) } };
}

export function validateCallEvent(body: unknown): Validation<{ callId: string; event: string }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const callId = asNonEmptyString(b.callId);
  const event = asNonEmptyString(b.event);
  if (!callId) return { ok: false, error: 'callId is required' };
  if (!event) return { ok: false, error: 'event is required' };
  return { ok: true, value: { callId, event } };
}

export function validateVoiceRespond(body: unknown): Validation<{ transcript: string; callId?: string; history: Turn[] }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const transcript = asNonEmptyString(b.transcript);
  if (!transcript) return { ok: false, error: 'transcript is required' };
  const callId = asNonEmptyString(b.callId);
  const history: Turn[] = [];
  if (Array.isArray(b.history)) {
    for (const turn of b.history) {
      const t = asRecord(turn);
      if (!t) continue;
      if ((t.role === 'user' || t.role === 'model') && typeof t.text === 'string') {
        history.push({ role: t.role, text: t.text });
      }
    }
  }
  return { ok: true, value: { transcript, history, ...(callId ? { callId } : {}) } };
}

export function validateVoiceSpeak(body: unknown): Validation<{ text: string; language: string; callId?: string }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const text = asNonEmptyString(b.text);
  if (!text) return { ok: false, error: 'text is required' };
  const language = asNonEmptyString(b.language) ?? 'hi-IN';
  const callId = asNonEmptyString(b.callId);
  return { ok: true, value: { text, language, ...(callId ? { callId } : {}) } };
}

export function validateVoiceTranscribe(body: unknown): Validation<{ audio: Buffer; callId?: string; languageHint?: string }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const audio = typeof b.audioBase64 === 'string' ? decodeBase64Pcm(b.audioBase64) : null;
  if (!audio) return { ok: false, error: 'audioBase64 must be base64 16-bit PCM' };
  const callId = asNonEmptyString(b.callId);
  const languageHint = asNonEmptyString(b.languageHint);
  return { ok: true, value: { audio, ...(callId ? { callId } : {}), ...(languageHint ? { languageHint } : {}) } };
}

export function validateOutboundCall(body: unknown): Validation<{ to: string; customField?: string }> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const rawTo = asNonEmptyString(b.to);
  if (!rawTo) return { ok: false, error: 'to phone number is required' };
  const normalized = normalizeExotelPhone(rawTo);
  const digits = normalized.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { ok: false, error: 'to must be a valid phone number (10-15 digits)' };
  }
  const customField = asNonEmptyString(b.customField) ?? undefined;
  return { ok: true, value: { to: normalized, customField } };
}

// ─── Routes ─────────────────────────────────────────────────────────────────

// POST /api/call/incoming — record an expected call. Does not place
// a call; Exotel/ECC does that and then calls the bot endpoint.
router.post('/call/incoming', (req: Request, res: Response) => {
  const result = validateIncomingCall(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const callId = result.value.callSid ?? `call_${Date.now()}`;
  log.info({ callId, from: result.value.from.slice(-2), to: result.value.to.slice(-2) }, 'Incoming call recorded');
  res.status(202).json({
    callId,
    status: 'accepted',
    botEndpoint: `${config.baseUrl}/bots/${config.exotelBotId}`,
    message: 'Call will be answered by the Exotel bot; no app or menu is needed.',
  });
});

// POST /api/call/events — Exotel / dashboard call events (ringing,
// answered, ended, failed). Logged, not acted on in Phase 1.
router.post('/call/events', (req: Request, res: Response) => {
  const result = validateCallEvent(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  log.info({ callId: result.value.callId, event: result.value.event }, 'Call event');
  res.json({ ok: true });
});

// GET /api/rtc/peers — online WebRTC peers available for browser-to-browser calls.
router.get('/rtc/peers', (_req: Request, res: Response) => {
  const peers = getOnlineRtcPeers();
  res.json({ data: peers, count: peers.length });
});

// POST /api/call/outbound — place an outbound Exotel call to a mobile number.
router.post('/call/outbound', async (req: Request, res: Response) => {
  const result = validateOutboundCall(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  try {
    const call = await placeExotelCall({
      toPhone: result.value.to,
      customField: result.value.customField ?? 'manual-test',
      statusCallbackPath: '/exotel/outbound-callback',
    });
    res.status(202).json({
      ok: true,
      callSid: call.callSid,
      status: call.status,
      toMasked: maskPhone(result.value.to),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Outbound call failed';
    log.error({ err, toMasked: maskPhone(result.value.to) }, 'Manual outbound call failed');
    res.status(502).json({ error: 'Outbound call failed', message });
  }
});

// GET /api/voice/session — active sessions (masked, no transcripts).
router.get('/voice/session', (_req: Request, res: Response) => {
  const sessions = sessionManager.getAllActive().map((s) => ({
    callId: s.callId,
    phoneMasked: s.phoneMasked,
    state: s.state,
    language: s.language,
    turnCount: s.history.filter((t) => t.role === 'user').length,
    startedAt: s.startedAt.toISOString(),
  }));
  res.json({ data: sessions, count: sessions.length });
});

// GET /api/voice/session/:callId
router.get('/voice/session/:callId', (req: Request, res: Response) => {
  const s = sessionManager.getSession(req.params['callId'] as string);
  if (!s) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json({
    callId: s.callId,
    phoneMasked: s.phoneMasked,
    state: s.state,
    language: s.language,
    languageConfirmed: s.languageConfirmed,
    turnCount: s.history.filter((t) => t.role === 'user').length,
    startedAt: s.startedAt.toISOString(),
    safetyFlag: s.safetyFlag ?? null,
  });
});

// POST /api/voice/transcribe — base64 16-bit PCM (8000 Hz) -> text.
router.post('/voice/transcribe', async (req: Request, res: Response) => {
  const result = validateVoiceTranscribe(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  try {
    const stt = await transcribeAudio(
      result.value.audio,
      result.value.callId ?? 'api',
      result.value.languageHint as 'hi' | 'hinglish' | 'en' | undefined
    );
    res.json(stt);
  } catch (err) {
    log.error({ err }, 'Transcribe failed');
    res.status(502).json({ error: 'Transcription failed' });
  }
});

// POST /api/voice/respond — transcript -> spoken reply text (no audio).
router.post('/voice/respond', async (req: Request, res: Response) => {
  const result = validateVoiceRespond(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  // Safety first (Phase 3): an emergency / OTP / scam transcript
  // never reaches the LLM — the warning is the whole reply, so
  // the assistant can never ask for or repeat an OTP here either.
  const safety = checkSafety(result.value.transcript);
  if (
    safety.action === 'emergency' ||
    safety.action === 'otp_warning' ||
    safety.action === 'scam_warning'
  ) {
    res.json({
      text: safety.response ?? '',
      language: detectLanguageFromTranscript(result.value.transcript),
      reminderExtracted: null,
      safetyAction: safety.action,
    });
    return;
  }
  try {
    const llm = await generateResponse(
      result.value.transcript,
      result.value.history,
      undefined,
      result.value.callId
    );
    res.json({ text: llm.text, language: llm.language, reminderExtracted: llm.reminderExtracted ?? null });
  } catch (err) {
    log.error({ err }, 'Respond failed');
    res.status(502).json({ error: 'Response generation failed' });
  }
});

// POST /api/voice/speak — text -> base64 16-bit PCM (8000 Hz).
router.post('/voice/speak', async (req: Request, res: Response) => {
  const result = validateVoiceSpeak(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  try {
    const pcm = await synthesize(result.value.text, result.value.language, result.value.callId ?? 'api');
    res.json({ audioBase64: pcm.toString('base64'), format: 'pcm16-8000', bytes: pcm.length });
  } catch (err) {
    log.error({ err }, 'Speak failed');
    res.status(502).json({ error: 'Speech synthesis failed' });
  }
});

export default router;
