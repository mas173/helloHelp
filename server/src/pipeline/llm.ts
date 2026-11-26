import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
  SchemaType,
} from '@google/generative-ai';
import { config } from '../config';
import { createCallLogger } from '../logger';
import { recordFailure } from '../observability/alerts';
import { detectLanguageFromTranscript } from './language';
import { supabase } from '../db/client';
import type { Scheme } from '../db/client';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface Turn {
  role: 'user' | 'model';
  text: string;
}

export interface ReminderExtraction {
  task: string;
  timeIst: string;
  repeat: 'none' | 'daily' | 'weekly';
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmResponse {
  text: string;
  reminderExtracted?: ReminderExtraction;
  language: string;
  /** Gemini usage for this turn, when the API reported it. */
  usage?: TokenUsage;
}

// ─── System Prompt ──────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are HelloHelp, a warm and helpful AI assistant for elderly Indians.
Rules:
1. Reply ONLY in the language the user last spoke (Hindi, English, or Hinglish). Match their language exactly.
2. Maximum 3 short sentences. Use simple, everyday words like a kind neighbour would.
3. For government schemes, ONLY use information provided to you. Never invent scheme details.
4. After giving information, ask: "Kya main aur samjhaun?" (or English equivalent).
5. If you don't know something, say: "Mujhe pakka nahi pata. Bank ya sarkari helpline se pooch lijiye."
6. Never give medical dosage advice. Always end medicine answers with doctor disclaimer.
7. If user says "repeat" or "dobara batao", repeat your last answer simply.
8. If user says "simple mein batao" or "aasaan bhasha mein", simplify even more.
9. Be warm, patient, never condescending.`;

// ─── Gemini client ───────────────────────────────────────────────────────────

const genAI = new GoogleGenerativeAI(config.geminiApiKey);

const extractReminderFn = {
  name: 'extract_reminder',
  description: 'Extract a reminder or task from the user message',
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      task: {
        type: SchemaType.STRING,
        description: 'Short description of the reminder task',
      },
      time_ist: {
        type: SchemaType.STRING,
        description: 'Time in HH:MM 24-hour format (IST)',
      },
      repeat: {
        type: SchemaType.STRING,
        enum: ['none', 'daily', 'weekly'],
        description: 'Recurrence frequency',
      },
    },
    required: ['task', 'time_ist', 'repeat'],
  },
};

/**
 * Language of the model's reply. The shared transcript detector is
 * used (Devanagari → hi, Hindi-family words → hinglish, else en);
 * a reply with no detectable language defaults to Hindi, this
 * assistant's first language.
 */
function detectLanguage(text: string): string {
  const detected = detectLanguageFromTranscript(text);
  return detected === 'unknown' ? 'hi' : detected;
}

async function callWithTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('LLM timeout')), ms)),
  ]);
}

async function doGenerate(
  transcript: string,
  history: Turn[],
  schemeContext?: string
): Promise<LlmResponse> {
  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
    systemInstruction: SYSTEM_PROMPT,
    tools: [{ functionDeclarations: [extractReminderFn] }],
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
    ],
  });

  // Build history (keep last 6 turns → 3 pairs)
  const recentHistory = history.slice(-6);
  const chatHistory = recentHistory.map(t => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));

  const chat = model.startChat({ history: chatHistory });

  let userMessage = transcript;
  if (schemeContext) {
    userMessage = `Context about relevant government scheme:\n${schemeContext}\n\nUser asked: ${transcript}`;
  }

  const result = await callWithTimeout(chat.sendMessage(userMessage), 15_000);
  const response = result.response;

  let responseText = '';
  let reminderExtracted: ReminderExtraction | undefined;

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if ('text' in part && part.text) {
      responseText += part.text;
    } else if ('functionCall' in part && part.functionCall?.name === 'extract_reminder') {
      const args = part.functionCall.args as {
        task: string;
        time_ist: string;
        repeat: 'none' | 'daily' | 'weekly';
      };
      reminderExtracted = {
        task: args.task,
        timeIst: args.time_ist,
        repeat: args.repeat,
      };
    }
  }

  if (!responseText) {
    responseText = response.text();
  }

  const language = detectLanguage(responseText);
  // usageMetadata is how Gemini reports token counts; it is the
  // input to per-call cost logging (Phase 5). Absent on older
  // SDK responses — then usage is simply unknown, not zero.
  const meta = response.usageMetadata as
    | { promptTokenCount?: number; candidatesTokenCount?: number }
    | undefined;
  const usage =
    meta && (meta.promptTokenCount !== undefined || meta.candidatesTokenCount !== undefined)
      ? {
          inputTokens: meta.promptTokenCount ?? 0,
          outputTokens: meta.candidatesTokenCount ?? 0,
        }
      : undefined;
  return { text: responseText, reminderExtracted, language, usage };
}

export async function generateResponse(
  transcript: string,
  history: Turn[],
  schemeContext?: string,
  callId?: string
): Promise<LlmResponse> {
  const log = createCallLogger(callId ?? 'unknown', '');
  try {
    log.info({ msg: 'LLM request', transcriptLen: transcript.length });
    const result = await doGenerate(transcript, history, schemeContext);
    log.info({ msg: 'LLM response', textLen: result.text.length, language: result.language });
    return result;
  } catch (err) {
    log.warn({ msg: 'LLM first attempt failed, retrying in 2s', err });
    await new Promise(r => setTimeout(r, 2000));
    try {
      const result = await doGenerate(transcript, history, schemeContext);
      return result;
    } catch (retryErr) {
      log.error({ msg: 'LLM retry failed', err: retryErr });
      recordFailure('llm', callId ?? 'unknown', retryErr instanceof Error ? retryErr.message : 'LLM failed');
      throw retryErr;
    }
  }
}

/**
 * Rephrases the last answer for a caller who did not understand it:
 * at most 2 very short sentences, everyday words only, in the
 * caller's language, adding no new information. On any failure it
 * returns the original answer, so the caller still hears a repeat
 * instead of an error.
 */
export interface SimplifyResult {
  text: string;
  usage?: TokenUsage;
}

export async function simplifyLastAnswer(
  lastAnswer: string,
  language: string,
  callId?: string
): Promise<SimplifyResult> {
  const log = createCallLogger(callId ?? 'unknown', '');
  const languageName =
    language === 'en' ? 'English' : language === 'hinglish' ? 'Hinglish' : 'Hindi';
  const prompt =
    `Rephrase this answer for an elderly person who did not understand it. ` +
    `Use at most 2 very short sentences, everyday words only, in ${languageName}. ` +
    `Do not add any new information.\n\nAnswer: ${lastAnswer}`;
  try {
    const model = genAI.getGenerativeModel({ model: config.geminiModel });
    const result = await callWithTimeout(model.generateContent(prompt), 15_000);
    const text = result.response.text().trim();
    const meta = result.response.usageMetadata as
      | { promptTokenCount?: number; candidatesTokenCount?: number }
      | undefined;
    const usage =
      meta && (meta.promptTokenCount !== undefined || meta.candidatesTokenCount !== undefined)
        ? {
            inputTokens: meta.promptTokenCount ?? 0,
            outputTokens: meta.candidatesTokenCount ?? 0,
          }
        : undefined;
    return { text: text || lastAnswer, usage };
  } catch (err) {
    log.warn({ msg: 'Simplify failed, repeating original answer', err });
    return { text: lastAnswer };
  }
}

export async function searchSchemes(query: string): Promise<SchemeSearchResult> {
  const keywords = query
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w.length > 2);

  if (keywords.length === 0) return { found: false, context: '' };

  try {
    const { data, error } = await supabase
      .from('schemes')
      .select('name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url')
      .overlaps('keywords', keywords)
      .limit(1)
      .single<Scheme>();

    if (error || !data) return { found: false, context: '' };

    return { found: true, context: formatSchemeAnswer(data) };
  } catch {
    return { found: false, context: '' };
  }
}

export interface SchemeSearchResult {
  /** True when a scheme row matched the query. */
  found: boolean;
  /** The scheme's details, as context for the model. Empty when not found. */
  context: string;
}

/** Formats one scheme row as context for the model. Helpline is always included when known. */
export function formatSchemeAnswer(data: Scheme): string {
  const parts: string[] = [];
  parts.push(`Scheme: ${data.name}${data.name_hindi ? ` (${data.name_hindi})` : ''}`);
  if (data.eligibility) parts.push(`Eligibility: ${data.eligibility}`);
  if (data.documents) parts.push(`Documents needed: ${data.documents}`);
  if (data.how_to_apply) parts.push(`How to apply: ${data.how_to_apply}`);
  if (data.helpline) parts.push(`Helpline: ${data.helpline}`);
  if (data.source_url) parts.push(`Source: ${data.source_url}`);
  return parts.join('\n');
}

const SCHEME_QUESTION_WORDS = [
  'pension', 'yojana', 'scheme', 'sarkari', 'sahayata', 'ayushman', 'pmjay',
  'vayoshri', 'elder', 'helpline', 'bima', 'scss', 'apy', 'atal', 'legal aid',
  'kanooni', 'widow', 'vidhwa', 'vridha', 'old age', 'budhapa', 'bpl',
];

/**
 * True when the caller is asking about a government scheme or
 * benefit. Used to decide the don't-know path: a scheme question
 * with no matching scheme row must never be answered from model
 * memory.
 */
export function isSchemeQuestion(text: string): boolean {
  const lower = text.toLowerCase();
  return SCHEME_QUESTION_WORDS.some((w) => lower.includes(w));
}

/**
 * The don't-know answer, in the caller's language. Said plainly,
 * with an offer of human help — never an invented answer.
 */
export function dontKnowMessage(language: string): string {
  if (language === 'en') {
    return "I don't have confirmed information about this. Shall I call a family member or someone who can help? Please say yes or no.";
  }
  return 'Iske baare mein mujhe pakka jaankari nahi hai. Kya main kisi parivar wale ya madad karne wale ko call karun? Haan ya na boliye.';
}
