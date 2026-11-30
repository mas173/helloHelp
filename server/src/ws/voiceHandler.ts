import WebSocket from 'ws';
import { IncomingMessage } from 'http';
import { sessionManager, type ChatTurn, type SessionState, type SessionStatus } from './sessionManager';
import { transcribeAudio } from '../pipeline/stt';
import { synthesizeStream } from '../pipeline/tts';
import {
  detectLanguageFromTranscript,
  interpretLanguageAnswer,
  resolveCallLanguage,
  resolveTtsLanguageCode,
  type DetectedLanguage,
  type SessionLanguage,
} from '../pipeline/language';
import { checkSafety } from '../pipeline/safety';
import {
  EMERGENCY_OFFER_PROMPT,
  ESCALATION_DECLINED_MESSAGE,
  NO_CONTACT_MESSAGE,
  contactCalledMessage,
  getClarificationPrompt,
  interpretEscalationAnswer,
  shouldEscalate,
  transferConnectingMessage,
} from './clarification';
import { getTopTrustedContact } from '../db/contacts';
import { makeEscalationCall } from '../reminders/outbound';
import {
  buildTransferPayload,
  requestTransfer,
  sendSessionEnd,
  type TransferIntent,
} from './exotelTransfer';
import {
  confirmReminder,
  extractReminder,
  formatReminderConfirmation,
  istToUtc,
  parseReminderFromText,
} from '../reminders/parser';
import {
  cancelReminder,
  formatReminderList,
  interpretCancelSelection,
  listPendingReminders,
  matchRemindersForCancel,
} from '../reminders/manage';
import { generateResponse, searchSchemes, simplifyLastAnswer, type ReminderExtraction, type TokenUsage } from '../pipeline/llm';
import { answerInLanguage, findEverydayAnswer } from '../pipeline/everydayInfo';
import {
  getLastModelAnswer,
  isCancelReminderRequest,
  isCreateReminderRequest,
  isEndRequest,
  isListRemindersRequest,
  isRepeatRequest,
  isSimplifyRequest,
} from './intents';
import { createCallLogger } from '../logger';
import { supabase } from '../db/client';
import {
  EXOTEL_DEFAULT_SAMPLE_RATE,
  buildClearMessage,
  buildMarkMessage,
  buildMediaMessage,
  chunkPcmForExotel,
  parseExotelMessage,
  type ExotelInbound,
} from './exotelProtocol';
import { consumeExotelToken } from './exotelTokens';
import { parseCallSetupResponse } from './exotelTransfer';
import {
  emptyUsage,
  estimateCost,
  pcmBytesToSeconds,
  type CallUsage,
} from '../pipeline/cost';

// ─── Constants ────────────────────────────────────────────────────────────────

const SILENCE_THRESHOLD = 300;
const BARGE_IN_THRESHOLD = 800;
const PRE_ROLL_MAX_BYTES = 8000; // 0.5s at 8kHz 16-bit mono
const END_OF_SPEECH_MS = 1100;
const ABSOLUTE_SILENCE_MS = 25000;

const GREETING = 'Namaste! Main HelloHelp hoon, ek AI sahayak. Aap kya poochna chahte hain?';
const SILENCE_PROMPT_HI = 'Kya aap wahan hain? Aap boliye.';
const SILENCE_PROMPT_EN = 'Are you still there? Please go ahead.';
const GOODBYE = 'Dhanyavaad, apna khayal rakhiye.';
const ERROR_MSG = 'Maaf kijiye, abhi dikkat hai. Thodi der baad call kijiye.';
const LANGUAGE_ASK_PROMPT = 'Aap Hindi mein baat karna pasand karenge ya English mein?';
const LANGUAGE_ACK_HI = 'Theek hai, main Hindi mein baat karunga.';
const LANGUAGE_ACK_EN = 'Okay, I will speak in English.';
const REMINDER_SAVED_HI = 'Theek hai, reminder set kar diya hai.';
const REMINDER_SAVED_EN = 'Okay, your reminder is set.';
const REMINDER_CANCELLED_HI = 'Theek hai, reminder set nahi kiya.';
const REMINDER_CANCELLED_EN = "Okay, I won't set the reminder.";
const REMINDER_NO_MATCH_HI = 'Aisa koi reminder nahi mila.';
const REMINDER_NO_MATCH_EN = 'I could not find a reminder like that.';
const REMINDER_CANCEL_DONE_HI = 'Theek hai, reminder cancel kar diya hai.';
const REMINDER_CANCEL_DONE_EN = 'Okay, the reminder is cancelled.';
const REMINDER_WHICH_ONE_HI = 'Kaunsa reminder cancel karun? Pehla ya dusra?';
const REMINDER_WHICH_ONE_EN = 'Which one should I cancel? The first or the second?';
const REMINDER_ASK_TIME_HI = 'Kis samay ka reminder set karun? Jaise shaam 6 baje ya 10 minute baad.';
const REMINDER_ASK_TIME_EN = 'What time should I set the reminder for? For example, 8 PM or in 10 minutes.';
const GREETING_MARK_NAME = 'greeting-done';

// IST offset
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function calculateRms(buffer: Buffer): number {
  let sum = 0;
  for (let i = 0; i < buffer.length - 1; i += 2) {
    const sample = buffer.readInt16LE(i);
    sum += sample * sample;
  }
  return Math.sqrt(sum / (buffer.length / 2));
}

function getIstTimeString(): string {
  const now = new Date(Date.now() + IST_OFFSET_MS);
  return `${now.toISOString().replace('T', ' ').substring(0, 19)} IST`;
}

function splitIntoSentences(text: string): string[] {
  return text.split(/(?<=[।.!?])\s+/).filter(s => s.trim().length > 0);
}

/**
 * Builds a concise caregiver summary from the full conversation log.
 */
export function buildCallSummary(chatLog: ChatTurn[]): string {
  const userTurns = chatLog.filter((t) => t.role === 'user').map((t) => t.text.trim()).filter(Boolean);
  const assistantTurns = chatLog.filter((t) => t.role === 'assistant').map((t) => t.text.trim()).filter(Boolean);

  if (userTurns.length === 0) {
    return (assistantTurns[assistantTurns.length - 1] ?? '').substring(0, 200);
  }

  const firstQuery = userTurns[0];
  const lastQuery = userTurns[userTurns.length - 1];
  const topicText =
    userTurns.length === 1
      ? firstQuery
      : `${firstQuery} ... ${lastQuery} (${userTurns.length} queries)`;
  const lastReply = assistantTurns[assistantTurns.length - 1] ?? '';
  const combined = lastReply ? `Asked: ${topicText} | Reply: ${lastReply}` : `Asked: ${topicText}`;
  return combined.length > 280 ? `${combined.slice(0, 277)}...` : combined;
}

// ─── Main handler ─────────────────────────────────────────────────────────────

export function handleVoiceConnection(ws: WebSocket, req: IncomingMessage): void {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  // Exotel mode: /ws/voice/<token> — the token was registered by the
  // bot endpoint (GET /bots/hellohelp/<token>). Demo mode:
  // /ws/voice?callId=...&phone=... with raw binary PCM (unchanged).
  const pathParts = url.pathname.split('/').filter(Boolean);
  const exotelToken = pathParts.length >= 3 ? pathParts[2] : undefined;
  const exotelMode = Boolean(exotelToken);

  if (exotelToken && !consumeExotelToken(exotelToken)) {
    createCallLogger('exotel-rejected', '').warn({ msg: 'WebSocket rejected: invalid or expired Exotel token' });
    ws.close(1008, 'Invalid or expired Exotel token');
    return;
  }

  // In Exotel mode the real callId / phone arrive later, in the
  // `start` event (call_sid, from, to). Until then there is no
  // session and no greeting — the greeting starts on `start`.
  let callId = url.searchParams.get('callId') ?? `call_${Date.now()}`;
  let phoneRaw = url.searchParams.get('phone') ?? 'unknown';
  const isReconnect = url.searchParams.get('reconnect') === '1';
  const reminderTask = url.searchParams.get('reminderTask')?.trim() || '';
  let log = createCallLogger(callId, '***');

  // Exotel stream state (null until `start`).
  let streamSid: string | null = null;
  let exotelStarted = false;
  let callSetupUrl: string | null = null;
  // Transfer / session-end URLs from call_setup_url (Phase 3).
  let transferUrl: string | null = null;
  let transferToken: string | null = null;
  let sessionEndUrl: string | null = null;
  let sessionEndToken: string | null = null;
  let transferRequested = false;
  let sessionEndSent = false;

  // Per-call usage for cost logging (Phase 5). Only successful
  // provider calls count: a failed STT/TTS/LLM turn is not billed
  // by the provider, and is not counted here either.
  const callUsage: CallUsage = emptyUsage();

  function addGeminiUsage(usage: TokenUsage): void {
    callUsage.geminiInputTokens += usage.inputTokens;
    callUsage.geminiOutputTokens += usage.outputTokens;
  }

  /** Best-effort session_end, once per call, never delaying hang-up. */
  function sendSessionEndBestEffort(): void {
    if (sessionEndSent || !sessionEndUrl || !sessionEndToken) return;
    sessionEndSent = true;
    sendSessionEnd(sessionEndUrl, sessionEndToken, callId)
      .then((ok) => log.info({ msg: 'session_end sent', ok }))
      .catch((err) => log.warn({ msg: 'session_end failed', err }));
  }

  if (!exotelMode) {
    const session = sessionManager.createSession(callId, phoneRaw);
    if (isReconnect) {
      const restored = sessionManager.consumeReconnectState(phoneRaw);
      if (restored) {
        sessionManager.updateSession(callId, restored);
      }
    }
    log = createCallLogger(callId, session.phoneMasked);
    session.deliverReminder = async (task: string): Promise<boolean> => {
      // Wait for any in-flight utterance processing or TTS playback to finish
      // so the reminder never interleaves over an active AI response.
      const waitDeadline = Date.now() + 10_000;
      while (Date.now() < waitDeadline) {
        const s = sessionManager.getSession(callId);
        if (!s || s.state === 'ended' || ws.readyState !== WebSocket.OPEN) {
          return false;
        }
        if (!processingUtterance && !s.isSpeaking && Date.now() >= playbackEndsAt) {
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      const current = sessionManager.getSession(callId);
      if (!current || current.state === 'ended' || ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      const msg =
        current.language === 'en'
          ? `Hello, this is your reminder for ${task}.`
          : `Namaste, aapki ${task} ka samay ho gaya hai.`;
      sendDemoEvent({ type: 'reminder_due', task, message: msg });
      await speak(msg);
      return true;
    };
  }

  log.info({ msg: 'Voice WebSocket connected', exotelMode });

  // Audio accumulation
  let audioBuffer: Buffer = Buffer.alloc(0);
  let speechBuffer: Buffer = Buffer.alloc(0); // buffer during active speech
  let hasSpeech = false;
  let endOfSpeechTimer: NodeJS.Timeout | null = null;
  let absoluteSilenceTimer: NodeJS.Timeout | null = null;
  let playbackStateTimer: NodeJS.Timeout | null = null;
  let bargeIn = false;
  let processingUtterance = false;
  let queuedUtterance: Buffer | null = null;
  let playbackEndsAt = 0;
  let callSaved = false;

  // ── Helpers ──

  function recordChatTurn(role: 'user' | 'assistant', text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const s = sessionManager.getSession(callId);
    if (!s) return;
    s.chatLog.push({
      role,
      text: trimmed,
      timestamp: new Date().toISOString(),
    });
  }

  function sendDemoEvent(payload: Record<string, unknown>): void {
    if (exotelMode || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(payload));
  }

  function clearPlaybackStateTimer() {
    if (playbackStateTimer) {
      clearTimeout(playbackStateTimer);
      playbackStateTimer = null;
    }
  }

  function setSessionState(state: SessionStatus, extra?: Partial<SessionState>): void {
    // Keep visual 'speaking' / 'greeting' state active while TTS audio is still playing
    // on the caller's speaker, unless explicitly ended by barge-in or playback timer.
    if (state === 'listening' && playbackStateTimer !== null && extra?.isSpeaking !== false) {
      return;
    }
    sessionManager.updateSession(callId, { state, ...extra });
    sendDemoEvent({ type: 'state', state });
  }

  function clearAbsoluteSilenceTimer() {
    if (absoluteSilenceTimer) {
      clearTimeout(absoluteSilenceTimer);
      absoluteSilenceTimer = null;
    }
  }

  function resetSilenceTimers() {
    if (endOfSpeechTimer) {
      clearTimeout(endOfSpeechTimer);
      endOfSpeechTimer = null;
    }
    clearAbsoluteSilenceTimer();
    clearPlaybackStateTimer();
  }

  function startAbsoluteSilenceTimer(delayMs: number = ABSOLUTE_SILENCE_MS) {
    clearAbsoluteSilenceTimer();
    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended' || s.state === 'thinking' || s.state === 'speaking' || processingUtterance) {
      return;
    }
    absoluteSilenceTimer = setTimeout(async () => {
      absoluteSilenceTimer = null;
      const cur = sessionManager.getSession(callId);
      if (!cur || cur.state !== 'listening' || processingUtterance || hasSpeech || Date.now() < playbackEndsAt) {
        return;
      }

      if (cur.silencePromptCount >= 2) {
        if (exotelMode) {
          await speakAndMaybeEnd(GOODBYE, true);
        }
        // Browser Demo / WebRTC sessions stay connected indefinitely until
        // the user disconnects or the server restarts.
        return;
      }
      sessionManager.updateSession(callId, { silencePromptCount: cur.silencePromptCount + 1 });
      const prompt = cur.language === 'en' ? SILENCE_PROMPT_EN : SILENCE_PROMPT_HI;
      await speak(prompt);
    }, Math.max(1000, delayMs));
  }

  function sendPcm(pcm: Buffer) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (exotelMode) {
      // Exotel: JSON media messages, audio chunked to 3.2 KB
      // multiples of 320 bytes (see exotelProtocol.ts).
      if (!streamSid) {
        log.warn({ msg: 'Dropping TTS audio: no Exotel stream yet' });
        return;
      }
      for (const chunk of chunkPcmForExotel(pcm)) {
        ws.send(buildMediaMessage(streamSid, chunk));
      }
      return;
    }
    // Demo mode: raw binary PCM, unchanged.
    ws.send(pcm);
  }

  function sendExotelClear() {
    if (exotelMode && streamSid && ws.readyState === WebSocket.OPEN) {
      ws.send(buildClearMessage(streamSid));
    }
  }

  function sendExotelMark(name: string) {
    if (exotelMode && streamSid && ws.readyState === WebSocket.OPEN) {
      ws.send(buildMarkMessage(streamSid, name));
    }
  }

  /**
   * Best-effort call to start.custom_parameters.call_setup_url.
   * POST {} returns the transfer URL + token and the session_end
   * URL + token for this call (valid 6 hours). A failure here
   * must not fail the call — greeting and answering work
   * without transfer, and escalation falls back to an outbound
   * call to a trusted contact (Phase 3).
   */
  async function fetchCallSetup(url: string): Promise<void> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) {
        log.warn({ msg: 'call_setup_url failed, continuing without transfer', status: res.status });
        return;
      }
      const cfg = parseCallSetupResponse(await res.json());
      transferUrl = cfg.transferUrl;
      transferToken = cfg.transferToken;
      sessionEndUrl = cfg.sessionEndUrl;
      sessionEndToken = cfg.sessionEndToken;
      log.info({
        msg: 'call_setup_url done',
        hasTransferUrl: Boolean(transferUrl),
        hasSessionEndUrl: Boolean(sessionEndUrl),
      });
    } catch (err) {
      log.warn({ msg: 'call_setup_url error, continuing without transfer', err });
    }
  }

  async function startExotelCall(start: Extract<ExotelInbound, { event: 'start' }>): Promise<void> {
    if (exotelStarted) return;
    exotelStarted = true;
    streamSid = start.streamSid;
    callSetupUrl = start.callSetupUrl ?? null;
    callId = start.callSid ?? start.streamSid;
    phoneRaw = start.from ?? 'unknown';
    const session = sessionManager.createSession(callId, phoneRaw);
    log = createCallLogger(callId, session.phoneMasked);
    log.info({
      msg: 'Exotel call started',
      streamSid,
      to: start.to,
      sampleRate: start.sampleRate,
      hasCallSetupUrl: Boolean(callSetupUrl),
    });
    if (start.sampleRate !== EXOTEL_DEFAULT_SAMPLE_RATE) {
      log.warn({
        msg: 'Exotel sample rate is not 8000 Hz — STT/TTS assume 8000 Hz; agree 8000 Hz in Exotel setup',
        sampleRate: start.sampleRate,
      });
    }
    if (callSetupUrl) {
      // Fire and forget: do not delay the greeting on this request.
      fetchCallSetup(callSetupUrl).catch((err) =>
        log.warn({ msg: 'call_setup_url async error', err })
      );
    }
    try {
      await speak(GREETING, 'greeting');
      sendExotelMark(GREETING_MARK_NAME);
      setSessionState('listening');
    } catch (err) {
      log.error({ msg: 'Greeting failed', err });
    }
  }

  async function speak(text: string, visualState: 'speaking' | 'greeting' = 'speaking'): Promise<void> {
    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') return;

    clearAbsoluteSilenceTimer();
    clearPlaybackStateTimer();
    setSessionState(visualState, { isSpeaking: true });
    bargeIn = false;
    recordChatTurn('assistant', text);
    sendDemoEvent({ type: 'transcript', speaker: 'assistant', text, isFinal: true });

    const sentences = splitIntoSentences(text);
    let totalPcmBytes = 0;
    try {
      await synthesizeStream(
        sentences,
        // Hindi and Hinglish both use the hi-IN voice; English uses en-IN.
        resolveTtsLanguageCode(s.language),
        (pcm: Buffer) => {
          if (bargeIn) return; // abort on barge-in
          totalPcmBytes += pcm.length;
          sendPcm(pcm);
        },
        callId
      );
      // Only count TTS that actually synthesised (Phase 5 cost).
      callUsage.ttsChars += text.length;
    } catch (err) {
      log.error({ msg: 'TTS speak error', err });
      sendDemoEvent({
        type: 'error',
        message: err instanceof Error ? err.message : 'TTS synthesis failed',
      });
    }

    const playbackDurationMs = bargeIn ? 0 : Math.ceil((totalPcmBytes / 16000) * 1000);
    playbackEndsAt = Date.now() + playbackDurationMs;

    if (bargeIn || playbackDurationMs === 0) {
      setSessionState('listening', { isSpeaking: false });
      startAbsoluteSilenceTimer(ABSOLUTE_SILENCE_MS);
    } else {
      // Keep the visual 'speaking'/'greeting' badge and animation active while
      // the audio plays in the caller's browser, then switch to 'listening'.
      playbackStateTimer = setTimeout(() => {
        playbackStateTimer = null;
        const cur = sessionManager.getSession(callId);
        if (!cur || cur.state === 'ended' || cur.state === 'thinking') return;
        setSessionState('listening', { isSpeaking: false });
        startAbsoluteSilenceTimer(ABSOLUTE_SILENCE_MS);
      }, playbackDurationMs);
    }
  }

  async function speakAndMaybeEnd(text: string, end = false): Promise<void> {
    await speak(text);
    if (end) {
      clearAbsoluteSilenceTimer();
      const waitMs = Math.max(0, Math.min(playbackEndsAt - Date.now() + 250, 4500));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      setSessionState('ended');
      sendDemoEvent({ type: 'end' });
      ws.close();
    }
  }

  /**
   * Escalate to a human, in priority order (Phase 3):
   *  1. Exotel agent transfer — POST the transfer URL with
   *     intent/language/summary. On success the WebSocket stays
   *     open and Exotel sends `stop` when the agent joins.
   *  2. Outbound call to the top trusted contact (consent=true,
   *     lowest priority) — the contact is asked to call back.
   *  3. Nothing available — the caller is told so honestly.
   * Returns what happened; the caller decides what to say next.
   * Never invents a contact or an agent, and never calls the
   * transfer API twice for one call.
   */
  async function attemptEscalation(
    intent: TransferIntent
  ): Promise<'transferred' | 'contact-called' | 'none'> {
    const s = sessionManager.getSession(callId);
    if (!s) return 'none';
    const summary =
      [...s.history].reverse().find((t) => t.role === 'user')?.text ??
      'Caller needs help.';

    if (!transferRequested && transferUrl && transferToken) {
      transferRequested = true;
      await speak(transferConnectingMessage(s.language));
      const result = await requestTransfer(
        transferUrl,
        transferToken,
        buildTransferPayload(intent, s.language, summary)
      );
      if (result.ok) {
        log.info({ msg: 'Transfer accepted, waiting for stop', intent });
        sessionManager.updateSession(callId, { state: 'transferring' });
        return 'transferred';
      }
      log.warn({ msg: 'Transfer failed, falling back to trusted contact', reason: result.reason });
    }

    const contact = await getTopTrustedContact(s.phoneMasked);
    if (contact) {
      try {
        await makeEscalationCall(contact);
        log.info({ msg: 'Escalation call to trusted contact placed', contactId: contact.id });
        await speak(contactCalledMessage(contact.name, s.language));
        return 'contact-called';
      } catch (err) {
        log.warn({ msg: 'Escalation call to trusted contact failed', err });
      }
    }
    return 'none';
  }

  async function saveCallToDb(): Promise<void> {
    if (callSaved) return;
    const s = sessionManager.getSession(callId);
    if (!s) return;
    callSaved = true;

    const summary = buildCallSummary(s.chatLog);
    const durationSeconds = Math.round((Date.now() - s.startedAt.getTime()) / 1000);
    const cost = estimateCost(callUsage);

    try {
      const { error } = await supabase.from('calls').insert({
        started_at: s.startedAt.toISOString(),
        ended_at: new Date().toISOString(),
        duration_seconds: durationSeconds,
        summary,
        language: s.language,
        safety_flag: s.safetyFlag ?? null,
        turn_count: s.chatLog.filter(t => t.role === 'user').length,
        transcript_turns: s.chatLog,
        phone_masked: s.phoneMasked,
        stt_seconds: Math.round(callUsage.sttSeconds * 100) / 100,
        tts_chars: callUsage.ttsChars,
        gemini_input_tokens: callUsage.geminiInputTokens,
        gemini_output_tokens: callUsage.geminiOutputTokens,
        cost_inr: cost.totalInr,
      });
      if (error) {
        log.error({ msg: 'Failed to save call to DB', err: error });
      } else {
        log.info({ msg: 'Call saved to DB', durationSeconds, turns: s.chatLog.length });
      }
    } catch (err) {
      log.error({ msg: 'Failed to save call to DB', err });
    }
  }

  async function saveReminderToDb(
    reminder: ReminderExtraction,
    phoneMasked: string,
    phoneRaw: string
  ): Promise<boolean> {
    const { task, timeIst, repeat } = reminder;

    // Convert the extracted IST time to a UTC ISO string before
    // storing. A raw IST string here would fire the reminder 5h30m
    // early (fixed in Phase 0).
    let remindAtUtc: string | null = null;
    try {
      if (!task || !timeIst) {
        throw new Error('Reminder extraction missing task or time');
      }
      remindAtUtc = istToUtc(timeIst).toISOString();
    } catch (convErr) {
      log.error({ msg: 'Invalid reminder time, not saving reminder', task, timeIst, err: convErr });
      return false;
    }

    try {
      const { error } = await supabase.from('reminders').insert({
        phone_masked: phoneMasked,
        phone_raw: phoneRaw,
        task,
        remind_at_utc: remindAtUtc,
        repeat,
        status: 'pending',
        attempts: 0,
      });
      if (error) {
        log.error({ msg: 'Failed to save reminder', err: error });
        return false;
      }
      log.info({ msg: 'Reminder saved', task, remindAtUtc, repeat });
      return true;
    } catch (dbErr) {
      log.error({ msg: 'Failed to save reminder', err: dbErr });
      return false;
    }
  }

  async function processUtterance(utterancePcm: Buffer): Promise<void> {
    if (processingUtterance) {
      queuedUtterance = utterancePcm;
      return;
    }
    processingUtterance = true;
    clearAbsoluteSilenceTimer();
    clearPlaybackStateTimer();

    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') {
      processingUtterance = false;
      return;
    }

    setSessionState('thinking');

    try {
      // 1. Safety check on raw audio length guard
      if (utterancePcm.length < 400) {
        // Too short — ignore
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 2. Transcribe — only pass language hint once confirmed so Turn 1
      // does not force an English caller into Hindi STT.
      let sttResult;
      try {
        sttResult = await transcribeAudio(
          utterancePcm,
          callId,
          s.languageConfirmed ? (s.language as SessionLanguage) : undefined
        );
        // Only successful transcriptions count towards STT cost.
        callUsage.sttSeconds += pcmBytesToSeconds(utterancePcm.length);
      } catch (err) {
        sendDemoEvent({
          type: 'error',
          message: err instanceof Error ? err.message : 'Speech recognition failed',
        });
        await speak(ERROR_MSG);
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      const transcript = sttResult.transcript.trim();
      if (transcript) {
        recordChatTurn('user', transcript);
        sendDemoEvent({ type: 'transcript', speaker: 'user', text: transcript, isFinal: true });
      }

      // 3. Safety check on transcript
      if (transcript) {
        const safety = checkSafety(transcript);
        if (safety.action === 'emergency') {
          // Emergency: give the 112 advice, then offer human help
          // once. The AI chat does NOT resume after this offer —
          // a decline or an unclear answer ends the call (step 6b).
          log.warn({ msg: 'Emergency safety triggered', transcript });
          sessionManager.updateSession(callId, {
            safetyFlag: 'emergency',
            escalationOffered: true,
            escalationReason: 'emergency',
          });
          await speak(safety.response ?? GOODBYE);
          await speak(EMERGENCY_OFFER_PROMPT);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        if (safety.action !== 'pass' && safety.action !== 'medicine_disclaimer') {
          sessionManager.updateSession(callId, { safetyFlag: safety.action });
          await speak(safety.response ?? '');
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
      }

      // 4. Low confidence check — up to 3 attempts, escalating help.
      // Attempt 3 offers human help instead of another repeat prompt.
      if (sttResult.lowConfidence || !transcript) {
        const currentSession = sessionManager.getSession(callId)!;
        const retries = currentSession.retryCount + 1;
        sessionManager.updateSession(callId, { retryCount: retries });
        if (shouldEscalate(retries)) {
          log.warn({ msg: 'Clarification escalated to human-help offer', retries });
          sessionManager.updateSession(callId, {
            escalationOffered: true,
            escalationReason: 'clarification',
          });
          await speak(getClarificationPrompt(retries) ?? '');
        } else {
          await speak(getClarificationPrompt(retries) ?? '');
        }
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 5. Reset retry count on good transcript
      sessionManager.updateSession(callId, { retryCount: 0 });

      // 5b. Language memory — STT is the primary source, every good turn.
      const sttLanguage = sttResult.language as DetectedLanguage;
      const transcriptLanguage = detectLanguageFromTranscript(transcript);
      const langSession = sessionManager.getSession(callId)!;

      // Answering the language question asked on an earlier turn.
      if (langSession.languageAsked && !langSession.languageConfirmed) {
        const chosen = interpretLanguageAnswer(transcript);
        if (chosen) {
          sessionManager.updateSession(callId, {
            language: chosen,
            languageConfirmed: true,
          });
          log.info({ msg: 'Language chosen by caller', language: chosen });
          await speak(chosen === 'en' ? LANGUAGE_ACK_EN : LANGUAGE_ACK_HI);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        // Answer did not name a language — keep the best guess and
        // never ask again, instead of looping the question.
        const bestGuess = resolveCallLanguage(
          langSession.language as SessionLanguage,
          sttLanguage,
          sttResult.confidence,
          transcriptLanguage
        );
        sessionManager.updateSession(callId, {
          language: bestGuess.language,
          languageConfirmed: true,
        });
        log.info({ msg: 'Language answer unclear, keeping best guess', language: bestGuess.language });
      } else if (
        transcriptLanguage === 'unknown' &&
        sttResult.confidence < 0.75 &&
        !langSession.languageAsked &&
        !langSession.languageConfirmed
      ) {
        // Only ask once when the transcript has no detectable language signal.
        sessionManager.updateSession(callId, { languageAsked: true });
        log.info({ msg: 'Language uncertain, asking caller once', sttLanguage, transcriptLanguage });
        await speak(LANGUAGE_ASK_PROMPT);
        setSessionState('listening');
        processingUtterance = false;
        return;
      } else {
        // When transcript clearly indicates English while STT defaulted to hi-IN,
        // trust transcriptLanguage so English queries are answered in English.
        const effectiveSttLang: DetectedLanguage =
          !langSession.languageConfirmed && transcriptLanguage === 'en' && sttLanguage === 'hi'
            ? 'en'
            : sttLanguage;
        const resolved = resolveCallLanguage(
          langSession.language as SessionLanguage,
          effectiveSttLang,
          sttResult.confidence,
          transcriptLanguage
        );
        sessionManager.updateSession(callId, {
          language: resolved.language,
          languageConfirmed: resolved.confirmed,
        });
      }

      // 6. End keywords
      if (isEndRequest(transcript)) {
        await speakAndMaybeEnd(GOODBYE, true);
        processingUtterance = false;
        return;
      }

      // 6b. Answer to the human-help offer (after 3 failed attempts,
      // or after an emergency). Phase 3: an accept escalates for
      // real — Exotel transfer first, then a call to the top
      // trusted contact, then the honest no-contact message.
      const escSession = sessionManager.getSession(callId)!;
      if (escSession.escalationOffered) {
        const answer = interpretEscalationAnswer(transcript);
        const reason = escSession.escalationReason ?? 'clarification';
        if (answer === 'accept') {
          sessionManager.updateSession(callId, {
            escalationOffered: false,
            escalationReason: null,
          });
          const outcome = await attemptEscalation(
            reason === 'emergency' ? 'emergency' : 'human-help'
          );
          if (outcome === 'transferred') {
            // Transfer accepted — keep the WebSocket open and wait
            // for Exotel's stop. Do not close, do not speak more.
            processingUtterance = false;
            return;
          }
          if (outcome === 'contact-called') {
            await speakAndMaybeEnd(GOODBYE, true);
            processingUtterance = false;
            return;
          }
          log.warn({ msg: 'Human help accepted, but no transfer or contact available' });
          await speak(NO_CONTACT_MESSAGE);
          await speakAndMaybeEnd(GOODBYE, true);
          processingUtterance = false;
          return;
        }
        if (answer === 'decline') {
          sessionManager.updateSession(callId, {
            escalationOffered: false,
            escalationReason: null,
            retryCount: 0,
          });
          if (reason === 'emergency') {
            // 112 advice was already given; no further AI chat.
            await speakAndMaybeEnd(GOODBYE, true);
            processingUtterance = false;
            return;
          }
          await speak(ESCALATION_DECLINED_MESSAGE);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        // Unclear answer — for an emergency, end the call (no
        // further AI chat); otherwise treat it as a fresh question.
        sessionManager.updateSession(callId, {
          escalationOffered: false,
          escalationReason: null,
          retryCount: 0,
        });
        if (reason === 'emergency') {
          await speakAndMaybeEnd(GOODBYE, true);
          processingUtterance = false;
          return;
        }
        log.info({ msg: 'Escalation answer unclear, treating turn as a new question' });
      }

      // 7a. Simplify request — rephrase the last answer in at most 2
      // very short sentences, in the caller's language. Checked
      // before repeat: "dobara samjhao" means explain again simply.
      const simplifySession = sessionManager.getSession(callId)!;
      if (isSimplifyRequest(transcript)) {
        const lastAnswer = getLastModelAnswer(simplifySession.history);
        if (lastAnswer) {
          const simplified = await simplifyLastAnswer(
            lastAnswer,
            simplifySession.language,
            callId
          );
          if (simplified.usage) addGeminiUsage(simplified.usage);
          const afterSimplify = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterSimplify.history, { role: 'model' as const, text: simplified.text }].slice(-6),
          });
          await speak(simplified.text);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        // No previous answer to simplify — fall through and let the
        // normal flow answer the question.
      }

      // 7. Repeat request
      const currentSession = sessionManager.getSession(callId)!;
      if (isRepeatRequest(transcript)) {
        const lastAnswer = getLastModelAnswer(currentSession.history);
        if (lastAnswer) {
          await speak(lastAnswer);
        } else {
          await speak(GREETING);
        }
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 7b. Answer to a pending reminder confirmation. End, simplify
      // and repeat above take priority, so "dobara batao" repeats the
      // confirmation and "samajh nahi aaya" simplifies it instead of
      // being misread as a "no".
      const remSession = sessionManager.getSession(callId)!;
      if (remSession.pendingReminder) {
        const pending = remSession.pendingReminder;
        const decision = confirmReminder(transcript);
        if (decision === 'confirm') {
          sessionManager.updateSession(callId, { pendingReminder: null });
          const saved = await saveReminderToDb(
            pending,
            remSession.phoneMasked,
            remSession.phoneRaw
          );
          if (saved) {
            sendDemoEvent({
              type: 'reminder_saved',
              reminder: {
                task: pending.task,
                timeIst: pending.timeIst,
                repeat: pending.repeat,
              },
            });
          }
          const message = saved
            ? remSession.language === 'en'
              ? REMINDER_SAVED_EN
              : REMINDER_SAVED_HI
            : ERROR_MSG;
          const afterSave = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [
              ...afterSave.history,
              { role: 'user' as const, text: transcript },
              { role: 'model' as const, text: message },
            ].slice(-6),
          });
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        if (decision === 'reject') {
          sessionManager.updateSession(callId, { pendingReminder: null });
          const message =
            remSession.language === 'en' ? REMINDER_CANCELLED_EN : REMINDER_CANCELLED_HI;
          const afterReject = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [
              ...afterReject.history,
              { role: 'user' as const, text: transcript },
              { role: 'model' as const, text: message },
            ].slice(-6),
          });
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        // Unclear — ask the confirmation again, keep it pending.
        log.info({ msg: 'Reminder confirmation unclear, asking again' });
        await speak(
          formatReminderConfirmation(pending.task, pending.timeIst, pending.repeat, remSession.language)
        );
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 7c. Answer to "kaunsi wali cancel karun?" — the caller is
      // picking one of several matching reminders. Checked after the
      // reminder confirmation above, so a pending confirmation still
      // takes priority over a cancel choice.
      const cancelSession = sessionManager.getSession(callId)!;
      if (cancelSession.pendingCancelMatches) {
        const matches = cancelSession.pendingCancelMatches;
        const picked = interpretCancelSelection(transcript, matches);
        if (picked !== null) {
          const chosen = matches[picked];
          sessionManager.updateSession(callId, { pendingCancelMatches: null });
          const done = await cancelReminder(chosen.id, cancelSession.phoneMasked);
          const message = done
            ? cancelSession.language === 'en'
              ? REMINDER_CANCEL_DONE_EN
              : REMINDER_CANCEL_DONE_HI
            : ERROR_MSG;
          const afterCancel = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterCancel.history, { role: 'model' as const, text: message }].slice(-6),
          });
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        // Unclear — read the matches again and ask once more.
        log.info({ msg: 'Cancel choice unclear, asking again' });
        await speak(
          formatReminderList(matches, cancelSession.language) +
            ' ' +
            (cancelSession.language === 'en' ? REMINDER_WHICH_ONE_EN : REMINDER_WHICH_ONE_HI)
        );
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 7d. List reminders by voice — read the caller's pending
      // reminders back, in their language. Scoped to the caller's
      // masked phone number, never another user's.
      const listSession = sessionManager.getSession(callId)!;
      if (isListRemindersRequest(transcript)) {
        const pending = await listPendingReminders(listSession.phoneMasked);
        const message = formatReminderList(pending, listSession.language);
        const afterList = sessionManager.getSession(callId)!;
        sessionManager.updateSession(callId, {
          history: [...afterList.history, { role: 'model' as const, text: message }].slice(-6),
        });
        await speak(message);
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 7e. Cancel a reminder by voice — by time, by task words, or
      // both. One match cancels at once; several matches ask the
      // caller to choose; no match is said honestly.
      const cancelReqSession = sessionManager.getSession(callId)!;
      if (isCancelReminderRequest(transcript)) {
        const pending = await listPendingReminders(cancelReqSession.phoneMasked);
        const matches = matchRemindersForCancel(pending, transcript);
        if (matches.length === 0) {
          const message =
            cancelReqSession.language === 'en' ? REMINDER_NO_MATCH_EN : REMINDER_NO_MATCH_HI;
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        if (matches.length === 1) {
          const done = await cancelReminder(matches[0].id, cancelReqSession.phoneMasked);
          const message = done
            ? cancelReqSession.language === 'en'
              ? REMINDER_CANCEL_DONE_EN
              : REMINDER_CANCEL_DONE_HI
            : ERROR_MSG;
          const afterCancel = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterCancel.history, { role: 'model' as const, text: message }].slice(-6),
          });
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        sessionManager.updateSession(callId, { pendingCancelMatches: matches });
        await speak(
          formatReminderList(matches, cancelReqSession.language) +
            ' ' +
            (cancelReqSession.language === 'en' ? REMINDER_WHICH_ONE_EN : REMINDER_WHICH_ONE_HI)
        );
        setSessionState('listening');
        processingUtterance = false;
        return;
      }

      // 8. Add user turn to history
      const updatedSession = sessionManager.getSession(callId)!;
      const history = [...updatedSession.history, { role: 'user' as const, text: transcript }];
      sessionManager.updateSession(callId, { history: history.slice(-6) });

      // 9. Search verified government schemes & everyday curated info.
      // When a verified scheme matches, inject it as context for Gemini.
      // When no curated topic matches, let Gemini answer the caller's
      // query directly instead of refusing with a blanket don't-know.
      const schemeResult = await searchSchemes(transcript);
      let schemeContext = schemeResult.context;
      if (!schemeResult.found) {
        const everyday = findEverydayAnswer(transcript);
        if (everyday) {
          const everydaySession = sessionManager.getSession(callId)!;
          const message = answerInLanguage(everyday, everydaySession.language);
          log.info({ msg: 'Everyday answer from curated source', topic: everyday.id });
          sessionManager.updateSession(callId, {
            history: [
              ...everydaySession.history,
              { role: 'user' as const, text: transcript },
              { role: 'model' as const, text: message },
            ].slice(-6),
          });
          await speak(message);
          setSessionState('listening');
          processingUtterance = false;
          return;
        }
        schemeContext = '';
      }

      // 10. Build extra context (always pass current IST time so relative
      // reminder times and follow-up turns resolve accurately)
      const timeNote = `Current time: ${getIstTimeString()}`;
      const contextNote = schemeContext ? `${timeNote}\n${schemeContext}` : timeNote;

      // 11. LLM (reminder turns use function calling; general queries use Google Search grounding)
      const lastModelMsg = [...updatedSession.history].reverse().find((t) => t.role === 'model')?.text ?? '';
      const isReminderTurn =
        isCreateReminderRequest(transcript) ||
        /kis samay|what time|reminder/i.test(lastModelMsg);

      let llmResponse;
      try {
        llmResponse = await generateResponse(
          transcript,
          updatedSession.history,
          contextNote,
          callId,
          { allowReminderTool: isReminderTurn, enableSearch: !isReminderTurn }
        );
        if (llmResponse.usage) addGeminiUsage(llmResponse.usage);
      } catch (err) {
        sendDemoEvent({
          type: 'error',
          message: err instanceof Error ? err.message : 'Assistant response failed',
        });
        await speak(ERROR_MSG);
        setSessionState('listening');
        return;
      }

      // 12. Update history. The session language is NOT overwritten
      // here — it comes from STT on every good turn (step 5b), not
      // from the language of the model's reply.
      const finalSession = sessionManager.getSession(callId)!;
      if (llmResponse.text.trim()) {
        sessionManager.updateSession(callId, {
          history: [
            ...finalSession.history,
            { role: 'model' as const, text: llmResponse.text },
          ].slice(-6),
        });
      }

      // 13. Handle medicine disclaimer — append if needed
      let responseText = llmResponse.text;
      const safetyCheck = checkSafety(transcript);
      if (safetyCheck.action === 'medicine_disclaimer') {
        responseText += ' ' + (safetyCheck.response ?? '');
      }

      // 14. Handle reminder extraction — confirm first, save later.
      // If Gemini responded with text only on an explicit reminder request,
      // fall back to deterministic / secondary extraction so reminders never drop.
      let extractedReminder: ReminderExtraction | null = llmResponse.reminderExtracted ?? null;
      if (!extractedReminder && isCreateReminderRequest(transcript)) {
        extractedReminder =
          parseReminderFromText(transcript) ??
          (await extractReminder(`${timeNote}\nUser: ${transcript}`, callId));
      }

      if (extractedReminder) {
        const { task, timeIst, repeat } = extractedReminder;
        let validTime = false;
        try {
          if (task && timeIst) {
            istToUtc(timeIst);
            validTime = true;
          }
        } catch {
          validTime = false;
        }

        const finalS = sessionManager.getSession(callId)!;
        if (!validTime) {
          const askTime =
            finalS.language === 'en' ? REMINDER_ASK_TIME_EN : REMINDER_ASK_TIME_HI;
          sessionManager.updateSession(callId, {
            history: [...finalS.history, { role: 'model' as const, text: askTime }].slice(-6),
          });
          await speak(askTime);
          setSessionState('listening');
          return;
        }

        log.info({ msg: 'Reminder extracted, awaiting confirmation', task, timeIst, repeat });
        const confirmation = formatReminderConfirmation(task, timeIst, repeat, finalS.language);
        sessionManager.updateSession(callId, {
          pendingReminder: extractedReminder,
          history: [...finalS.history, { role: 'model' as const, text: confirmation }].slice(-6),
        });
        await speak(confirmation);
        setSessionState('listening');
        return;
      }

      // 15. Stream TTS response
      await speak(responseText);
      setSessionState('listening');
    } catch (err) {
      log.error({ msg: 'processUtterance error', err });
      try {
        await speak(ERROR_MSG);
      } catch {}
      setSessionState('listening');
    } finally {
      processingUtterance = false;
      if (queuedUtterance) {
        const nextUtterance = queuedUtterance;
        queuedUtterance = null;
        processUtterance(nextUtterance).catch((e) =>
          log.error({ msg: 'queued utterance error', e })
        );
      }
    }
  }

  // ── Startup ──

  // Demo mode only: the session already exists, so greet at once.
  // Exotel mode: the greeting waits for the `start` event, which
  // carries the caller's number and the stream_sid.
  if (!exotelMode) {
    if (isReconnect) {
      setSessionState('listening', { isSpeaking: false });
      startAbsoluteSilenceTimer(ABSOLUTE_SILENCE_MS);
    } else {
      (async () => {
        try {
          const initialSpeech = reminderTask
            ? `Namaste, aapki ${reminderTask} ka samay ho gaya hai. Kya aapko aur koi madad chahiye?`
            : GREETING;
          await speak(initialSpeech, 'greeting');
          setSessionState('listening');
        } catch (err) {
          log.error({ msg: 'Greeting failed', err });
        }
      })().catch(err => log.error({ msg: 'Startup error', err }));
    }
  }

  // ── Incoming audio (shared by demo binary PCM and Exotel media) ──

  function handlePcmChunk(chunk: Buffer): void {
    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') return;

    const rms = calculateRms(chunk);
    const speakerActive = s.state === 'speaking' || s.state === 'greeting' || Date.now() < playbackEndsAt;

    // Barge-in only on strong speech above speaker bleed threshold.
    if (rms > BARGE_IN_THRESHOLD && speakerActive) {
      bargeIn = true;
      playbackEndsAt = 0;
      clearPlaybackStateTimer();
      sendExotelClear();
      sendDemoEvent({ type: 'barge_in' });
      setSessionState('listening', { isSpeaking: false });
    }

    audioBuffer = Buffer.concat([audioBuffer, chunk]);
    if (!hasSpeech && audioBuffer.length > PRE_ROLL_MAX_BYTES) {
      audioBuffer = audioBuffer.subarray(audioBuffer.length - PRE_ROLL_MAX_BYTES);
    }

    const activeThreshold = speakerActive && !hasSpeech ? BARGE_IN_THRESHOLD : SILENCE_THRESHOLD;

    if (rms > activeThreshold) {
      // Active speech
      hasSpeech = true;
      speechBuffer = audioBuffer; // capture up to now
      resetSilenceTimers();
      sessionManager.updateSession(callId, { silencePromptCount: 0 });
    } else {
      // Silence
      if (hasSpeech && !endOfSpeechTimer) {
        // Start end-of-speech countdown
        endOfSpeechTimer = setTimeout(() => {
          endOfSpeechTimer = null;
          const capturedBuffer = speechBuffer;
          audioBuffer = Buffer.alloc(0);
          speechBuffer = Buffer.alloc(0);
          hasSpeech = false;
          processUtterance(capturedBuffer).catch(err =>
            log.error({ msg: 'processUtterance async error', err })
          );
        }, END_OF_SPEECH_MS);
      } else if (
        !hasSpeech &&
        !absoluteSilenceTimer &&
        s.state === 'listening' &&
        !processingUtterance &&
        Date.now() >= playbackEndsAt
      ) {
        // Only start silence countdown when genuinely idle after audio playback finishes
        startAbsoluteSilenceTimer();
      }
    }
  }

  // ── Incoming WebSocket frames ──

  ws.on('message', (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
    if (isBinary) {
      // Demo mode: raw binary PCM. Exotel never sends binary frames.
      if (exotelMode) {
        log.warn({ msg: 'Ignoring binary frame on an Exotel connection' });
        return;
      }
      const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      handlePcmChunk(chunk);
      return;
    }

    // Text frames: Exotel JSON protocol. Demo clients send none.
    const text = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
    const msg = parseExotelMessage(text);
    if (!msg) {
      log.warn({ msg: 'Ignoring malformed Exotel message' });
      return;
    }

    switch (msg.event) {
      case 'connected':
        log.info({ msg: 'Exotel connected, waiting for start' });
        break;
      case 'start':
        startExotelCall(msg).catch((err) =>
          log.error({ msg: 'startExotelCall error', err })
        );
        break;
      case 'media':
        if (!exotelStarted) {
          log.warn({ msg: 'Exotel media before start, ignoring' });
          return;
        }
        if (msg.streamSid !== streamSid) {
          log.warn({ msg: 'Exotel media for an unknown stream, ignoring' });
          return;
        }
        handlePcmChunk(msg.payload);
        break;
      case 'dtmf': {
        log.info({ msg: 'Exotel DTMF', digit: msg.digit });
        const s = sessionManager.getSession(callId);
        if (s?.state === 'speaking') {
          bargeIn = true;
          sendExotelClear();
          sessionManager.updateSession(callId, { state: 'listening', isSpeaking: false });
        }
        break;
      }
      case 'mark':
        log.info({ msg: 'Exotel mark played', name: msg.name });
        break;
      case 'stop':
        log.info({ msg: 'Exotel stop', reason: msg.reason });
        // Never call the transfer API after stop (Exotel docs).
        // Close at once: the DB save and session_end are
        // fire-and-forget, because a slow / unreachable service
        // must never delay hanging up (found by the Phase 1
        // smoke test — awaiting the save left the socket open
        // after stop).
        resetSilenceTimers();
        sessionManager.updateSession(callId, { state: 'ended' });
        sendSessionEndBestEffort();
        saveCallToDb().catch((err) => log.error({ msg: 'Failed to save call to DB', err }));
        sessionManager.deleteSession(callId);
        if (ws.readyState === WebSocket.OPEN) ws.close();
        break;
    }
  });

  ws.on('close', () => {
    log.info({ msg: 'WebSocket closed' });
    resetSilenceTimers();
    if (absoluteSilenceTimer) clearTimeout(absoluteSilenceTimer);
    // Closing the WebSocket is how the bot ends the call; ECC hangs
    // up the caller. session_end is best-effort (Phase 3) and the
    // DB save is fire-and-forget, so a slow service never delays
    // cleanup.
    sendSessionEndBestEffort();
    if (!exotelMode) {
      sessionManager.archiveForReconnect(callId);
    }
    saveCallToDb().catch((err) => log.error({ msg: 'Failed to save call to DB', err }));
    sessionManager.deleteSession(callId);
  });

  ws.on('error', (err) => {
    log.error({ msg: 'WebSocket error', err });
    resetSilenceTimers();
    if (absoluteSilenceTimer) clearTimeout(absoluteSilenceTimer);
    sendSessionEndBestEffort();
    if (!exotelMode) {
      sessionManager.archiveForReconnect(callId);
    }
    saveCallToDb().catch((e) => log.error({ msg: 'Failed to save call to DB', err: e }));
    sessionManager.deleteSession(callId);
  });
}
