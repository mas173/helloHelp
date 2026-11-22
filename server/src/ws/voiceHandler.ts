import WebSocket from 'ws';
import { IncomingMessage } from 'http';
import { sessionManager } from './sessionManager';
import { transcribeAudio } from '../pipeline/stt';
import { synthesize, synthesizeStream } from '../pipeline/tts';
import {
  detectLanguageFromTranscript,
  interpretLanguageAnswer,
  isLanguageUncertain,
  resolveCallLanguage,
  resolveTtsLanguageCode,
  type DetectedLanguage,
  type SessionLanguage,
} from '../pipeline/language';
import { checkSafety } from '../pipeline/safety';
import {
  ESCALATION_DECLINED_MESSAGE,
  NO_CONTACT_MESSAGE,
  getClarificationPrompt,
  interpretEscalationAnswer,
  shouldEscalate,
} from './clarification';
import { confirmReminder, formatReminderConfirmation, istToUtc } from '../reminders/parser';
import { generateResponse, searchSchemes, simplifyLastAnswer, type ReminderExtraction } from '../pipeline/llm';
import {
  getLastModelAnswer,
  isEndRequest,
  isRepeatRequest,
  isSimplifyRequest,
} from './intents';
import { createCallLogger } from '../logger';
import { supabase } from '../db/client';

// ─── Constants ────────────────────────────────────────────────────────────────

const SILENCE_THRESHOLD = 300;
const END_OF_SPEECH_MS = 1500;
const ABSOLUTE_SILENCE_MS = 8000;

const GREETING = 'Namaste! Main HelloHelp hoon, ek AI sahayak. Aap kya poochna chahte hain?';
const SILENCE_PROMPT = 'Kya aap wahan hain? Aap boliye.';
const GOODBYE = 'Dhanyavaad, apna khayal rakhiye.';
const ERROR_MSG = 'Maaf kijiye, abhi dikkat hai. Thodi der baad call kijiye.';
const LANGUAGE_ASK_PROMPT = 'Aap Hindi mein baat karna pasand karenge ya English mein?';
const LANGUAGE_ACK_HI = 'Theek hai, main Hindi mein baat karunga.';
const LANGUAGE_ACK_EN = 'Okay, I will speak in English.';
const REMINDER_SAVED_HI = 'Theek hai, reminder set kar diya hai.';
const REMINDER_SAVED_EN = 'Okay, your reminder is set.';
const REMINDER_CANCELLED_HI = 'Theek hai, reminder set nahi kiya.';
const REMINDER_CANCELLED_EN = "Okay, I won't set the reminder.";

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

// ─── Main handler ─────────────────────────────────────────────────────────────

export function handleVoiceConnection(ws: WebSocket, req: IncomingMessage): void {
  // Extract callId and phone from query params (Exotel passes these)
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const callId = url.searchParams.get('callId') ?? `call_${Date.now()}`;
  const phoneRaw = url.searchParams.get('phone') ?? 'unknown';

  const session = sessionManager.createSession(callId, phoneRaw);
  const log = createCallLogger(callId, session.phoneMasked);

  log.info({ msg: 'Voice WebSocket connected' });

  // Audio accumulation
  let audioBuffer: Buffer = Buffer.alloc(0);
  let speechBuffer: Buffer = Buffer.alloc(0); // buffer during active speech
  let hasSpeech = false;
  let endOfSpeechTimer: NodeJS.Timeout | null = null;
  let absoluteSilenceTimer: NodeJS.Timeout | null = null;
  let bargeIn = false;
  let processingUtterance = false;

  // ── Helpers ──

  function resetSilenceTimers() {
    if (endOfSpeechTimer) {
      clearTimeout(endOfSpeechTimer);
      endOfSpeechTimer = null;
    }
    if (absoluteSilenceTimer) {
      clearTimeout(absoluteSilenceTimer);
      absoluteSilenceTimer = null;
    }
  }

  function startAbsoluteSilenceTimer() {
    if (absoluteSilenceTimer) return;
    absoluteSilenceTimer = setTimeout(async () => {
      const s = sessionManager.getSession(callId);
      if (!s || s.state === 'ended') return;

      if (s.silencePromptCount >= 2) {
        await speakAndMaybeEnd(GOODBYE, true);
        return;
      }
      sessionManager.updateSession(callId, { silencePromptCount: s.silencePromptCount + 1 });
      await speak(SILENCE_PROMPT);
      absoluteSilenceTimer = null;
      startAbsoluteSilenceTimer();
    }, ABSOLUTE_SILENCE_MS);
  }

  function sendPcm(pcm: Buffer) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(pcm);
    }
  }

  async function speak(text: string): Promise<void> {
    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') return;

    sessionManager.updateSession(callId, { state: 'speaking', isSpeaking: true });
    bargeIn = false;

    const sentences = splitIntoSentences(text);
    try {
      await synthesizeStream(
        sentences,
        // Hindi and Hinglish both use the hi-IN voice; English uses en-IN.
        resolveTtsLanguageCode(s.language),
        (pcm: Buffer) => {
          if (bargeIn) return; // abort on barge-in
          sendPcm(pcm);
        },
        callId
      );
    } catch (err) {
      log.error({ msg: 'TTS speak error', err });
    }

    if (!bargeIn) {
      sessionManager.updateSession(callId, { state: 'listening', isSpeaking: false });
    } else {
      sessionManager.updateSession(callId, { isSpeaking: false });
    }
  }

  async function speakAndMaybeEnd(text: string, end = false): Promise<void> {
    await speak(text);
    if (end) {
      sessionManager.updateSession(callId, { state: 'ended' });
      ws.close();
    }
  }

  async function saveCallToDb(): Promise<void> {
    const s = sessionManager.getSession(callId);
    if (!s) return;

    const lastModelTurn = [...s.history].reverse().find(t => t.role === 'model');
    const summary = lastModelTurn?.text?.substring(0, 200) ?? '';
    const durationSeconds = Math.round((Date.now() - s.startedAt.getTime()) / 1000);

    try {
      await supabase.from('calls').insert({
        started_at: s.startedAt.toISOString(),
        ended_at: new Date().toISOString(),
        duration_seconds: durationSeconds,
        summary,
        language: s.language,
        safety_flag: s.safetyFlag ?? null,
        turn_count: s.history.filter(t => t.role === 'user').length,
        transcript_turns: s.history.map(t => ({ role: t.role, text: t.text, ts: Date.now() })),
      });
      log.info({ msg: 'Call saved to DB', durationSeconds });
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
      await supabase.from('reminders').insert({
        phone_masked: phoneMasked,
        phone_raw: phoneRaw,
        task,
        remind_at_utc: remindAtUtc,
        repeat,
        status: 'pending',
        attempts: 0,
      });
      log.info({ msg: 'Reminder saved', task, remindAtUtc, repeat });
      return true;
    } catch (dbErr) {
      log.error({ msg: 'Failed to save reminder', err: dbErr });
      return false;
    }
  }

  async function processUtterance(utterancePcm: Buffer): Promise<void> {
    if (processingUtterance) return;
    processingUtterance = true;

    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') {
      processingUtterance = false;
      return;
    }

    sessionManager.updateSession(callId, { state: 'thinking' });

    try {
      // 1. Safety check on raw audio length guard
      if (utterancePcm.length < 400) {
        // Too short — ignore
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      }

      // 2. Transcribe — pass the caller's known language as a hint so
      // STT does not have to re-detect it every turn.
      let sttResult;
      try {
        sttResult = await transcribeAudio(
          utterancePcm,
          callId,
          s.language as SessionLanguage
        );
      } catch {
        await speak(ERROR_MSG);
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      }

      const transcript = sttResult.transcript.trim();

      // 3. Safety check on transcript
      if (transcript) {
        const safety = checkSafety(transcript);
        if (safety.action === 'emergency') {
          log.warn({ msg: 'Emergency safety triggered', transcript });
          sessionManager.updateSession(callId, { safetyFlag: 'emergency' });
          await speakAndMaybeEnd(safety.response ?? GOODBYE, true);
          processingUtterance = false;
          return;
        }
        if (safety.action !== 'pass' && safety.action !== 'medicine_disclaimer') {
          sessionManager.updateSession(callId, { safetyFlag: safety.action });
          await speak(safety.response ?? '');
          sessionManager.updateSession(callId, { state: 'listening' });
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
          sessionManager.updateSession(callId, { escalationOffered: true });
          await speak(getClarificationPrompt(retries) ?? '');
        } else {
          await speak(getClarificationPrompt(retries) ?? '');
        }
        sessionManager.updateSession(callId, { state: 'listening' });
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
          sessionManager.updateSession(callId, { state: 'listening' });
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
        isLanguageUncertain(sttResult.confidence, sttLanguage, transcriptLanguage) &&
        !langSession.languageAsked &&
        !langSession.languageConfirmed
      ) {
        // Uncertain language — ask once, politely, and remember the
        // answer next turn. This turn's content is set aside.
        sessionManager.updateSession(callId, { languageAsked: true });
        log.info({ msg: 'Language uncertain, asking caller once', sttLanguage, transcriptLanguage });
        await speak(LANGUAGE_ASK_PROMPT);
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      } else {
        const resolved = resolveCallLanguage(
          langSession.language as SessionLanguage,
          sttLanguage,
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

      // 6b. Answer to the human-help offer (after 3 failed attempts).
      const escSession = sessionManager.getSession(callId)!;
      if (escSession.escalationOffered) {
        const answer = interpretEscalationAnswer(transcript);
        if (answer === 'accept') {
          // No trusted contacts are configured yet (Phase 3). Say so
          // honestly and end politely — never invent a contact.
          log.warn({ msg: 'Human help accepted, but no contact configured' });
          sessionManager.updateSession(callId, { escalationOffered: false });
          await speak(NO_CONTACT_MESSAGE);
          await speakAndMaybeEnd(GOODBYE, true);
          processingUtterance = false;
          return;
        }
        if (answer === 'decline') {
          sessionManager.updateSession(callId, {
            escalationOffered: false,
            retryCount: 0,
          });
          await speak(ESCALATION_DECLINED_MESSAGE);
          sessionManager.updateSession(callId, { state: 'listening' });
          processingUtterance = false;
          return;
        }
        // Unclear answer — treat this turn as a fresh question.
        sessionManager.updateSession(callId, {
          escalationOffered: false,
          retryCount: 0,
        });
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
          const afterSimplify = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterSimplify.history, { role: 'model' as const, text: simplified }].slice(-6),
          });
          await speak(simplified);
          sessionManager.updateSession(callId, { state: 'listening' });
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
        sessionManager.updateSession(callId, { state: 'listening' });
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
          const message = saved
            ? remSession.language === 'en'
              ? REMINDER_SAVED_EN
              : REMINDER_SAVED_HI
            : ERROR_MSG;
          const afterSave = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterSave.history, { role: 'model' as const, text: message }].slice(-6),
          });
          await speak(message);
          sessionManager.updateSession(callId, { state: 'listening' });
          processingUtterance = false;
          return;
        }
        if (decision === 'reject') {
          sessionManager.updateSession(callId, { pendingReminder: null });
          const message =
            remSession.language === 'en' ? REMINDER_CANCELLED_EN : REMINDER_CANCELLED_HI;
          const afterReject = sessionManager.getSession(callId)!;
          sessionManager.updateSession(callId, {
            history: [...afterReject.history, { role: 'model' as const, text: message }].slice(-6),
          });
          await speak(message);
          sessionManager.updateSession(callId, { state: 'listening' });
          processingUtterance = false;
          return;
        }
        // Unclear — ask the confirmation again, keep it pending.
        log.info({ msg: 'Reminder confirmation unclear, asking again' });
        await speak(
          formatReminderConfirmation(pending.task, pending.timeIst, pending.repeat, remSession.language)
        );
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      }

      // 8. Add user turn to history
      const updatedSession = sessionManager.getSession(callId)!;
      const history = [...updatedSession.history, { role: 'user' as const, text: transcript }];
      sessionManager.updateSession(callId, { history: history.slice(-6) });

      // 9. Search schemes
      const schemeContext = await searchSchemes(transcript);

      // 10. Build extra context (IST time for reminders)
      let contextNote: string | undefined = schemeContext || undefined;
      if (/remind|yaad|time|baj[ae]|kal|aaj/i.test(transcript)) {
        const timeNote = `Current time: ${getIstTimeString()}`;
        contextNote = contextNote ? `${timeNote}\n${contextNote}` : timeNote;
      }

      // 11. LLM
      let llmResponse;
      try {
        llmResponse = await generateResponse(
          transcript,
          updatedSession.history,
          contextNote,
          callId
        );
      } catch {
        await speak(ERROR_MSG);
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      }

      // 12. Update history. The session language is NOT overwritten
      // here — it comes from STT on every good turn (step 5b), not
      // from the language of the model's reply.
      const finalSession = sessionManager.getSession(callId)!;
      const updatedHistory = [
        ...finalSession.history,
        { role: 'model' as const, text: llmResponse.text },
      ];
      sessionManager.updateSession(callId, {
        history: updatedHistory.slice(-6),
      });

      // 13. Handle medicine disclaimer — append if needed
      let responseText = llmResponse.text;
      const safetyCheck = checkSafety(transcript);
      if (safetyCheck.action === 'medicine_disclaimer') {
        responseText += ' ' + (safetyCheck.response ?? '');
      }

      // 14. Handle reminder extraction — confirm first, save later.
      // Nothing is written to the database here. The reminder is held
      // as pending, read back to the caller, and saved only when the
      // caller says yes on the next turn (step 7b). This is the
      // confirm-before-action rule: an uncertain extraction must
      // never create a reminder on its own.
      if (llmResponse.reminderExtracted) {
        const { task, timeIst, repeat } = llmResponse.reminderExtracted;
        log.info({ msg: 'Reminder extracted, awaiting confirmation', task, timeIst, repeat });
        const finalS = sessionManager.getSession(callId)!;
        const confirmation = formatReminderConfirmation(task, timeIst, repeat, finalS.language);
        sessionManager.updateSession(callId, {
          pendingReminder: llmResponse.reminderExtracted,
          history: [...finalS.history, { role: 'model' as const, text: confirmation }].slice(-6),
        });
        await speak(confirmation);
        sessionManager.updateSession(callId, { state: 'listening' });
        processingUtterance = false;
        return;
      }

      // 15. Stream TTS response
      await speak(responseText);
      sessionManager.updateSession(callId, { state: 'listening' });
    } catch (err) {
      log.error({ msg: 'processUtterance error', err });
      try {
        await speak(ERROR_MSG);
      } catch {}
      sessionManager.updateSession(callId, { state: 'listening' });
    } finally {
      processingUtterance = false;
    }
  }

  // ── Startup ──

  (async () => {
    try {
      sessionManager.updateSession(callId, { state: 'greeting' });
      await speak(GREETING);
      sessionManager.updateSession(callId, { state: 'listening' });
      startAbsoluteSilenceTimer();
    } catch (err) {
      log.error({ msg: 'Greeting failed', err });
    }
  })().catch(err => log.error({ msg: 'Startup error', err }));

  // ── Incoming audio ──

  ws.on('message', (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
    if (!isBinary) return; // ignore text frames

    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
    const s = sessionManager.getSession(callId);
    if (!s || s.state === 'ended') return;

    // Barge-in: if speaking, abort
    if (s.state === 'speaking') {
      bargeIn = true;
      sessionManager.updateSession(callId, { state: 'listening', isSpeaking: false });
    }

    const rms = calculateRms(chunk);
    audioBuffer = Buffer.concat([audioBuffer, chunk]);

    if (rms > SILENCE_THRESHOLD) {
      // Active speech
      hasSpeech = true;
      speechBuffer = audioBuffer; // capture up to now
      resetSilenceTimers();

      // Restart absolute silence timer (we have speech activity)
      if (absoluteSilenceTimer) {
        clearTimeout(absoluteSilenceTimer);
        absoluteSilenceTimer = null;
      }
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
          startAbsoluteSilenceTimer();
          processUtterance(capturedBuffer).catch(err =>
            log.error({ msg: 'processUtterance async error', err })
          );
        }, END_OF_SPEECH_MS);
      } else if (!hasSpeech) {
        // Pure silence from start — ensure absolute silence timer running
        if (!absoluteSilenceTimer) {
          startAbsoluteSilenceTimer();
        }
      }
    }
  });

  ws.on('close', async () => {
    log.info({ msg: 'WebSocket closed' });
    resetSilenceTimers();
    if (absoluteSilenceTimer) clearTimeout(absoluteSilenceTimer);
    await saveCallToDb();
    sessionManager.deleteSession(callId);
  });

  ws.on('error', async (err) => {
    log.error({ msg: 'WebSocket error', err });
    resetSilenceTimers();
    if (absoluteSilenceTimer) clearTimeout(absoluteSilenceTimer);
    await saveCallToDb();
    sessionManager.deleteSession(callId);
  });
}
