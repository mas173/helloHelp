import { maskPhone } from '../config';
import type { ReminderExtraction, Turn } from '../pipeline/llm';
import type { Reminder } from '../db/client';

// ─── State types ─────────────────────────────────────────────────────────────

export type SessionStatus = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'transferring' | 'ended';

/** Why human help was offered: 3 failed understandings, or an emergency. */
export type EscalationReason = 'clarification' | 'emergency' | null;

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface SessionState {
  callId: string;
  phoneMasked: string;
  phoneRaw: string;
  state: SessionStatus;
  history: Turn[];
  /** Complete conversation log persisted to calls.transcript_turns (7-day retention). */
  chatLog: ChatTurn[];
  silenceTimer?: NodeJS.Timeout;
  retryCount: number;
  silencePromptCount: number;
  userId?: string;
  language: string;
  /** True once the caller's language has been established confidently. */
  languageConfirmed: boolean;
  /** True once the "Hindi ya English?" question has been asked. Asked at most once per call. */
  languageAsked: boolean;
  /** True while the caller is being offered human help after repeated misunderstandings. */
  escalationOffered: boolean;
  /** Why the offer was made — 'emergency' offers end the AI chat if declined or unclear. */
  escalationReason: EscalationReason;
  /**
   * A reminder extracted by the LLM, waiting for the caller's yes/no.
   * It is saved only on confirmation — never directly on extraction.
   */
  pendingReminder: ReminderExtraction | null;
  /**
   * Reminders matching a cancel request, waiting for the caller to
   * pick one ("pehli wali", "dawai wali"). Null when no choice is
   * pending.
   */
  pendingCancelMatches: Reminder[] | null;
  startedAt: Date;
  safetyFlag?: string;
  currentTtsPcmChunks: Buffer[];
  isSpeaking: boolean;
  /** Optional live browser reminder delivery hook for active Demo/WebRTC sessions. */
  deliverReminder?: (task: string) => Promise<boolean>;
}

// ─── SessionManager ───────────────────────────────────────────────────────────

/**
 * Normalizes a caller identifier for matching across Demo (+91...), WebRTC (10-digit or peerId),
 * and stored reminders. For 10+ digit phone numbers, returns the last 10 digits.
 */
export function normalizeCallerKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'unknown') return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && /^[\d+\s()-]+$/.test(trimmed)) {
    return digits.slice(-10);
  }
  return trimmed.toLowerCase();
}

function formatCallerIdentifier(phoneRaw: string): string {
  const trimmed = phoneRaw.trim();
  if (!trimmed || trimmed === 'unknown') return 'Unknown';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 6) {
    return maskPhone(trimmed);
  }
  return trimmed;
}

const RECONNECT_TTL_MS = 15 * 60 * 1000;

interface ArchivedReconnectState {
  history: Turn[];
  chatLog: ChatTurn[];
  language: string;
  languageConfirmed: boolean;
  savedAt: number;
}

class SessionManager {
  private sessions = new Map<string, SessionState>();
  private archived = new Map<string, ArchivedReconnectState>();

  archiveForReconnect(callId: string): void {
    const session = this.sessions.get(callId);
    if (!session || session.history.length === 0) return;
    const key = normalizeCallerKey(session.phoneRaw);
    if (!key) return;
    this.archived.set(key, {
      history: [...session.history],
      chatLog: [...session.chatLog],
      language: session.language,
      languageConfirmed: session.languageConfirmed,
      savedAt: Date.now(),
    });
  }

  consumeReconnectState(phoneRaw: string): Omit<ArchivedReconnectState, 'savedAt'> | undefined {
    const key = normalizeCallerKey(phoneRaw);
    if (!key) return undefined;
    const entry = this.archived.get(key);
    if (!entry) return undefined;
    this.archived.delete(key);
    if (Date.now() - entry.savedAt > RECONNECT_TTL_MS) {
      return undefined;
    }
    return {
      history: entry.history,
      chatLog: entry.chatLog,
      language: entry.language,
      languageConfirmed: entry.languageConfirmed,
    };
  }

  createSession(callId: string, phoneRaw: string): SessionState {
    const session: SessionState = {
      callId,
      phoneMasked: formatCallerIdentifier(phoneRaw),
      phoneRaw,
      state: 'greeting',
      history: [],
      chatLog: [],
      retryCount: 0,
      silencePromptCount: 0,
      language: 'hi',
      languageConfirmed: false,
      languageAsked: false,
      escalationOffered: false,
      escalationReason: null,
      pendingReminder: null,
      pendingCancelMatches: null,
      startedAt: new Date(),
      currentTtsPcmChunks: [],
      isSpeaking: false,
    };
    this.sessions.set(callId, session);
    return session;
  }

  getSession(callId: string): SessionState | undefined {
    return this.sessions.get(callId);
  }

  updateSession(callId: string, partial: Partial<SessionState>): void {
    const session = this.sessions.get(callId);
    if (!session) return;
    Object.assign(session, partial);
  }

  deleteSession(callId: string): void {
    const session = this.sessions.get(callId);
    if (session?.silenceTimer) {
      clearTimeout(session.silenceTimer);
    }
    this.sessions.delete(callId);
  }

  getAllActive(): SessionState[] {
    return Array.from(this.sessions.values());
  }

  findActiveByCaller(phoneMasked: string, phoneRaw: string): SessionState | undefined {
    const targetKey = normalizeCallerKey(phoneRaw);
    for (const session of this.sessions.values()) {
      if (session.state === 'ended') continue;
      if (
        (phoneRaw && session.phoneRaw === phoneRaw) ||
        (phoneMasked && session.phoneMasked === phoneMasked) ||
        (targetKey && normalizeCallerKey(session.phoneRaw) === targetKey)
      ) {
        return session;
      }
    }
    return undefined;
  }
}

export const sessionManager = new SessionManager();
