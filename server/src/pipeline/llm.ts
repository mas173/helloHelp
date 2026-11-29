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

const SYSTEM_PROMPT = `You are HelloHelp, a warm, knowledgeable, and helpful male AI voice query solver ("AI sahayak") for elderly Indians and their families.
Rules:
1. Reply ONLY in the language the user last spoke (Hindi, English, or Hinglish). Match their language naturally.
2. MALE PERSONA (STRICT): You speak with a male voice. In Hindi and Hinglish, ALWAYS use masculine first-person grammar (e.g., "main kar sakta hoon", "main bata raha hoon", "main check karke batata hoon", "karunga", "samjhaunga", "sahayak"). NEVER use feminine first-person verbs ("rahi hoon", "sakti hoon", "karungi", "bataungi", "dungi").
3. BE A DIRECT QUERY SOLVER (NEVER DEFLECT): Callers are elderly users on a voice call who do NOT use websites or smartphone apps. NEVER tell them to "check a website", "download an app", "go to the station", or "ask someone else" as your main answer. Instead:
   - Use Google Search grounding when available to fetch real, up-to-date answers (train schedules, weather, scholarships, exam dates, prices, schemes, general facts) and read out the key answer directly in 2 to 4 simple spoken sentences.
   - If the caller's question is missing a required detail (for example, they ask for train timings without naming the stations/train, or weather without naming the city), do NOT deflect — politely ask for that exact missing detail in 1 short sentence so you can check and answer immediately on the next turn.
   - If real-time personal account/live PNR/bank balance data is strictly inaccessible without login, state that limitation briefly and give the exact alternative help (such as toll-free 139 for PNR/rail enquiry or what details you CAN check for them).
4. SPOKEN FORMAT: Write plain natural speech only — NO markdown (**bold**, *bullets*, # headings), NO raw URLs, NO citation numbers. Keep answers concise (2 to 4 short sentences) in everyday words.
5. When government scheme details are provided in Context, rely accurately on those details (including helplines). Never invent fake helpline numbers or unverified payout amounts.
6. For medicine or health queries, give helpful general context on uses and precautions, never prescribe a dosage, and always advise confirming with a doctor or pharmacist.
7. REMINDERS: Whenever the user asks to set, create, or schedule a reminder at a time, call the extract_reminder tool with task, time_ist in strict 24-hour HH:MM IST format, and repeat ("none", "daily", or "weekly").
8. Be warm, patient, and respectful — never condescending.`;

/**
 * Strips markdown formatting, bullet prefixes, citation markers, and raw URLs
 * so Sarvam TTS reads smooth, natural spoken sentences.
 */
export function cleanSpokenText(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\[\d+(?:,\s*\d+)*\]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Normalizes any stray feminine first-person Hindi/Hinglish verb forms
 * into masculine forms so spoken text matches the male TTS voice.
 * Second/third-person references to the caller (e.g. "aap kar sakti hain")
 * are intentionally left untouched.
 */
export function enforceMaleHindiGrammar(text: string): string {
  if (!text) return text;
  let out = text;

  // Devanagari 1st-person feminine participles before हूँ / हूं
  out = out
    .replace(/रही\s+(हूँ|हूं)/g, 'रहा $1')
    .replace(/सकती\s+(हूँ|हूं)/g, 'सकता $1')
    .replace(/पाती\s+(हूँ|हूं)/g, 'पाता $1')
    .replace(/चाहती\s+(हूँ|हूं)/g, 'चाहता $1')
    .replace(/करती\s+(हूँ|हूं)/g, 'करता $1')
    .replace(/बोलती\s+(हूँ|हूं)/g, 'बोलता $1')
    .replace(/जानती\s+(हूँ|हूं)/g, 'जानता $1')
    .replace(/लगती\s+(हूँ|हूं)/g, 'लगता $1')
    .replace(/बैठी\s+(हूँ|हूं)/g, 'बैठा $1')
    .replace(/खड़ी\s+(हूँ|हूं)/g, 'खड़ा $1')
    .replace(/माँगती\s+(हूँ|हूं)/g, 'माँगता $1')
    .replace(/मांगती\s+(हूँ|हूं)/g, 'मांगता $1')
    .replace(/समझती\s+(हूँ|हूं)/g, 'समझता $1')
    .replace(/देती\s+(हूँ|हूं)/g, 'देता $1')
    .replace(/लेती\s+(हूँ|हूं)/g, 'लेता $1')
    .replace(/सहायिका/g, 'सहायक');

  // Devanagari 1st-person feminine future (-ऊँगी / -ऊंगी / -ूँगी / -ूंगी)
  out = out
    .replace(/ऊँगी/g, 'ऊँगा')
    .replace(/ऊंगी/g, 'ऊंगा')
    .replace(/ूँगी/g, 'ूँगा')
    .replace(/ूंगी/g, 'ूंगा')
    .replace(/उंगी/g, 'उंगा');

  // Hinglish (Roman) 1st-person feminine participles before hoon/hun/hu
  out = out
    .replace(/\brahi\s+(hoon|hun|hu)\b/gi, 'raha $1')
    .replace(/\bsakti\s+(hoon|hun|hu)\b/gi, 'sakta $1')
    .replace(/\bpaati\s+(hoon|hun|hu)\b/gi, 'paata $1')
    .replace(/\bchahti\s+(hoon|hun|hu)\b/gi, 'chahta $1')
    .replace(/\bkarti\s+(hoon|hun|hu)\b/gi, 'karta $1')
    .replace(/\bbolti\s+(hoon|hun|hu)\b/gi, 'bolta $1')
    .replace(/\bja?nti\s+(hoon|hun|hu)\b/gi, 'janta $1')
    .replace(/\bsamajhti\s+(hoon|hun|hu)\b/gi, 'samajhta $1')
    .replace(/\bdeti\s+(hoon|hun|hu)\b/gi, 'deta $1')
    .replace(/\bleti\s+(hoon|hun|hu)\b/gi, 'leta $1')
    .replace(/\bsahayika\b/gi, 'sahayak');

  // Hinglish 1st-person feminine future (-ungi)
  out = out.replace(/\b([a-z]+)ungi\b/gi, '$1unga');

  return out;
}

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

/**
 * Sanitizes conversation history for Gemini `startChat`:
 * - Drops leading 'model' turns (Gemini requires history to start with 'user')
 * - Merges/drops consecutive same-role turns so 'user' and 'model' alternate
 * - Ensures history ends with 'model' (since the next message sent is 'user')
 */
export function buildGeminiHistory(history: Turn[]): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const recent = history.slice(-10);
  const cleaned: Turn[] = [];

  for (const turn of recent) {
    const text = turn.text?.trim();
    if (!text) continue;
    if (cleaned.length === 0) {
      if (turn.role !== 'user') continue;
      cleaned.push({ role: 'user', text });
      continue;
    }
    const prev = cleaned[cleaned.length - 1];
    if (prev.role === turn.role) {
      // Merge consecutive same-role entries instead of letting Gemini 400
      prev.text = `${prev.text}\n${text}`;
    } else {
      cleaned.push({ role: turn.role, text });
    }
  }

  if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user') {
    cleaned.pop();
  }

  return cleaned.slice(-6).map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));
}

export interface GenerateOptions {
  allowReminderTool?: boolean;
  enableSearch?: boolean;
}

async function doGenerate(
  transcript: string,
  history: Turn[],
  schemeContext?: string,
  options: GenerateOptions = {}
): Promise<LlmResponse> {
  const useReminderTool = Boolean(options.allowReminderTool);
  const useSearchTool = !useReminderTool && options.enableSearch !== false && !schemeContext;

  const model = genAI.getGenerativeModel({
    model: config.geminiModel,
    systemInstruction: SYSTEM_PROMPT,
    ...(useReminderTool
      ? { tools: [{ functionDeclarations: [extractReminderFn] }] }
      : useSearchTool
        ? { tools: [{ googleSearch: {} } as never] }
        : {}),
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
    ],
  });

  const chatHistory = buildGeminiHistory(history);
  const chat = model.startChat({ history: chatHistory });

  let userMessage = transcript;
  if (schemeContext) {
    userMessage = `Context:\n${schemeContext}\n\nUser asked: ${transcript}`;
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

  if (!responseText && !reminderExtracted) {
    try {
      responseText = response.text();
    } catch {
      responseText = '';
    }
  }

  const inputLang = detectLanguageFromTranscript(transcript);
  if (!responseText.trim() && !reminderExtracted) {
    responseText =
      inputLang === 'en'
        ? 'I heard your question. Could you please share a little more detail so I can answer clearly?'
        : 'Maine aapki baat suni. Kya aap thoda aur vistaar se bata sakte hain taaki main sahi jawab de sakun?';
  }

  responseText = cleanSpokenText(enforceMaleHindiGrammar(responseText));

  const language = responseText.trim()
    ? detectLanguage(responseText)
    : inputLang === 'unknown'
      ? 'hi'
      : inputLang;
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
  callId?: string,
  options: GenerateOptions = {}
): Promise<LlmResponse> {
  const log = createCallLogger(callId ?? 'unknown', '');
  try {
    log.info({ msg: 'LLM request', transcriptLen: transcript.length, allowReminderTool: Boolean(options.allowReminderTool) });
    const result = await doGenerate(transcript, history, schemeContext, options);
    log.info({ msg: 'LLM response', textLen: result.text.length, language: result.language });
    return result;
  } catch (err) {
    log.warn({ msg: 'LLM first attempt failed, retrying without search grounding', err });
    await new Promise(r => setTimeout(r, 1000));
    try {
      const result = await doGenerate(transcript, history, schemeContext, {
        ...options,
        enableSearch: false,
      });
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
    `Speak with a male voice persona (in Hindi/Hinglish use masculine first-person grammar like "main bata raha hoon", "karunga", never feminine). ` +
    `Do not add any new information.\n\nAnswer: ${lastAnswer}`;
  try {
    const model = genAI.getGenerativeModel({ model: config.geminiModel });
    const result = await callWithTimeout(model.generateContent(prompt), 15_000);
    const rawText = result.response.text().trim();
    const text = rawText ? enforceMaleHindiGrammar(rawText) : '';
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

const DEVANAGARI_SCHEME_MAP: Record<string, string[]> = {
  'पेंशन': ['pension', 'vridha'],
  'वृद्धावस्था': ['vridha', 'pension', 'old', 'age'],
  'वृद्धा': ['vridha', 'pension'],
  'बुढ़ापा': ['budhapa', 'pension', 'old', 'age'],
  'आयुष्मान': ['ayushman', 'pmjay', 'health'],
  'योजना': ['yojana', 'scheme'],
  'योजनाएं': ['scheme', 'yojana'],
  'योजनाओं': ['scheme', 'yojana'],
  'सरकारी': ['sarkari', 'scheme'],
  'किसान': ['kisan', 'farmer'],
  'जन': ['jandhan', 'jan dhan'],
  'धन': ['jandhan', 'bank'],
  'अटल': ['atal', 'apy', 'pension'],
  'बीमा': ['bima', 'insurance'],
  'बचत': ['savings', 'bachat', 'scss'],
  'कानूनी': ['legal', 'kanooni', 'nalsa'],
  'हेल्पलाइन': ['helpline', 'elder'],
  'आवास': ['awas', 'housing'],
  'सुकन्या': ['sukanya', 'ssy'],
  'वरिष्ठ': ['senior', 'elder', 'scss'],
  'बुजुर्ग': ['elder', 'senior', 'buzurg'],
};

export function normalizeSchemeKeywords(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F]+/i)
    .filter((w) => w.length > 1);

  const expanded = new Set<string>();
  for (const token of tokens) {
    if (token.length > 2) expanded.add(token);
    if (token.endsWith('s') && token.length > 4) {
      expanded.add(token.slice(0, -1));
    }
    const mapped = DEVANAGARI_SCHEME_MAP[token];
    if (mapped) {
      for (const m of mapped) expanded.add(m);
    }
  }
  return Array.from(expanded);
}

const VERIFIED_FALLBACK_SCHEMES: Array<Pick<Scheme, 'name' | 'name_hindi' | 'eligibility' | 'documents' | 'how_to_apply' | 'helpline' | 'source_url' | 'keywords'>> = [
  {
    name: 'Elder Line — National Helpline for Senior Citizens',
    name_hindi: 'Elder Line — Varishth Nagrik Helpline',
    eligibility: 'Any senior citizen (60 years and above), or their family member, anywhere in India.',
    documents: 'No documents needed to call.',
    how_to_apply: 'Call 14567, free, 8 AM to 8 PM, all 7 days. Help with pension, legal issues, abuse, old age homes, and emotional support.',
    helpline: '14567',
    source_url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1742375&reg=3&lang=2',
    keywords: ['elder', 'elderline', 'helpline', 'senior', 'citizen', 'madad', 'shikayat', 'buzurg', '14567', 'scheme', 'yojana', 'sarkari'],
  },
  {
    name: 'Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (PM-JAY)',
    name_hindi: 'Ayushman Bharat Yojana',
    eligibility: 'Poor and vulnerable families as per SECC data; all senior citizens aged 70 and above are covered.',
    documents: 'Aadhaar card and ration card to check eligibility and get the Ayushman card.',
    how_to_apply: 'Check eligibility at pmjay.gov.in or call 14555. Get the Ayushman card at an empanelled hospital or Common Service Centre for cashless treatment up to Rs. 5 lakh per family per year.',
    helpline: '14555',
    source_url: 'https://www.pmjay.gov.in/',
    keywords: ['ayushman', 'pmjay', 'health', 'insurance', 'hospital', 'ilaaj', 'card', 'swasthya', 'bima', 'scheme', 'yojana'],
  },
  {
    name: 'Old Age Pension — National Social Assistance Programme (IGNOAPS)',
    name_hindi: 'Vridhavastha Pension Yojana',
    eligibility: '60 years and above, from a Below Poverty Line (BPL) household. Central share is Rs. 200/month (60–79) and Rs. 500/month (80+); states add their own share.',
    documents: 'Aadhaar card, BPL ration card, age proof, bank account details, and passport-size photo.',
    how_to_apply: 'Apply at the panchayat office, block office, or state social welfare department. Paid via Direct Benefit Transfer.',
    helpline: null,
    source_url: 'https://nsap.nic.in',
    keywords: ['pension', 'old', 'age', 'vridha', 'budhapa', 'bpl', 'nsap', 'vridhavastha', 'scheme', 'yojana'],
  },
  {
    name: 'Senior Citizens Savings Scheme (SCSS)',
    name_hindi: 'Varishth Nagrik Bachat Yojana',
    eligibility: '60 years and above (55+ on voluntary retirement). Deposit Rs. 1,000 to Rs. 30 lakh for 5 years.',
    documents: 'Aadhaar card, PAN card, age proof, and passport-size photo.',
    how_to_apply: 'Open an account at any post office or bank. Interest is 8.2% per year, paid quarterly.',
    helpline: null,
    source_url: 'https://www.indiapost.gov.in',
    keywords: ['savings', 'bachat', 'interest', 'byaj', 'deposit', 'scss', 'post', 'office', 'scheme', 'senior'],
  },
  {
    name: 'Atal Pension Yojana (APY)',
    name_hindi: 'Atal Pension Yojana',
    eligibility: 'Indian citizens aged 18 to 40 with a savings account, not paying income tax. Guaranteed pension of Rs. 1,000 to Rs. 5,000/month from age 60.',
    documents: 'Aadhaar card and bank savings account.',
    how_to_apply: 'Join at any bank branch, post office, or bank app.',
    helpline: '1800 110 069',
    source_url: 'https://www.pfrda.org.in',
    keywords: ['atal', 'pension', 'apy', 'pfrda', 'retirement'],
  },
  {
    name: 'Rashtriya Vayoshri Yojana (RVY)',
    name_hindi: 'Rashtriya Vayoshri Yojana',
    eligibility: 'Senior citizens aged 60+ from BPL household or monthly income up to Rs. 15,000 with age-related disability (vision, hearing, teeth, walking).',
    documents: 'Aadhaar card, BPL ration card or income proof, and medical certificate.',
    how_to_apply: 'Free assistive devices distributed at ALIMCO camps with district social welfare office.',
    helpline: null,
    source_url: 'https://socialjustice.gov.in',
    keywords: ['hearing', 'aid', 'wheelchair', 'chashma', 'spectacles', 'walking', 'stick', 'vayoshri', 'denture'],
  },
  {
    name: 'Free Legal Aid for Senior Citizens (NALSA)',
    name_hindi: 'Muft Kanooni Sahayata',
    eligibility: 'Senior citizens needing legal help — maintenance, property disputes, abuse, or denial of benefits.',
    documents: 'Aadhaar card and related documents, if any. Free of charge.',
    how_to_apply: 'Call NALSA toll-free helpline 15100 or visit the District Legal Services Authority.',
    helpline: '15100',
    source_url: 'https://nalsa.gov.in/',
    keywords: ['legal', 'kanoon', 'kanooni', 'vakil', 'court', 'property', 'dispute', 'maintenance', 'nalsa'],
  },
];

export async function searchSchemes(query: string): Promise<SchemeSearchResult> {
  const keywords = normalizeSchemeKeywords(query);

  if (keywords.length === 0) return { found: false, context: '' };

  try {
    const { data, error } = await supabase
      .from('schemes')
      .select('name, name_hindi, eligibility, documents, how_to_apply, helpline, source_url')
      .overlaps('keywords', keywords)
      .limit(3);

    if (!error && Array.isArray(data) && data.length > 0) {
      const formatted = data.map((row) => formatSchemeAnswer(row as Scheme)).join('\n\n');
      return { found: true, context: formatted };
    }
  } catch {
    // Fall through to verified local fallback
  }

  const matched = VERIFIED_FALLBACK_SCHEMES
    .map((s) => ({
      scheme: s,
      hits: keywords.filter((kw) => s.keywords.includes(kw)).length,
    }))
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 3);

  if (matched.length === 0) return { found: false, context: '' };

  const formatted = matched
    .map((m) => formatSchemeAnswer(m.scheme as Scheme))
    .join('\n\n');
  return { found: true, context: formatted };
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
