# Phase 2 — Elderly-First Language and Conversation

**Branch:** `phase-2-language` (from `dev` `cdaa7b4`, the Phase 0 merge)
**Date:** 22 Nov 2026
**Scope:** language and conversation for elderly callers — Hindi, Hinglish,
Indian English, Bhojpuri- and Maithili-influenced Hindi, slow speakers,
repeaters, code-switching. No live provider calls were made in this phase;
tests run with `NODE_ENV=test` dummy keys.

**Verification:** `npx tsc --noEmit` clean in `server/`;
`NODE_ENV=test npx vitest run` green — 66 tests (28 language, 17 reminder,
8 intents, 7 clarification, 6 safety).

**Deliberately not done here:** Phase 1 (Exotel JSON protocol + HTTPS bot
endpoint) is still open. `/ws/voice` still expects raw binary PCM frames.
Phase 2 was designed so it works with the current handler and is ready
for the JSON protocol: all language, clarification, intent and
confirmation logic is decoupled from audio handling — it works on
transcripts and session state, never on raw audio frames.

## 1. What changed, per feature

### 1. STT language handling (`ecf6cef`)

- `server/src/pipeline/language.ts` (new): one module for language
  questions — `detectLanguageFromTranscript`, `normalizeSttLanguage`,
  `resolveSttLanguageCode`, `resolveTtsLanguageCode`,
  `resolveCallLanguage`, `isLanguageUncertain`,
  `interpretLanguageAnswer`.
- `server/src/pipeline/stt.ts`: the hardcoded `hi-IN` is gone. The
  language sent to Sarvam is resolved per call: the caller's known
  language is the hint (hinglish → `hi-IN` on the v2 model), otherwise
  the new `SARVAM_STT_LANGUAGE` config (default `hi-IN`). `auto` is
  documented as Saaras v4 only and falls back to `hi-IN` on v2 instead
  of failing the call. Sarvam's returned `language_code` is normalised
  to a session language (`hi-IN` → `hi`) instead of being passed
  through raw.
- `server/src/pipeline/llm.ts`: the private word-list `detectLanguage`
  now uses the shared transcript detector.
- `server/src/config.ts`, `.env.example`: `SARVAM_STT_LANGUAGE` added.
  STT / TTS / Gemini model versions are unchanged (`saaras:v2`,
  `bulbul:v1`, `gemini-1.5-flash`) — a model upgrade stays an env
  change, not a silent default change.

### 2. Language memory per session (`db78dd8`)

- `server/src/ws/sessionManager.ts`: sessions now store
  `languageConfirmed` and `languageAsked`, both false at call start.
- `server/src/ws/voiceHandler.ts`: on every good turn, the session
  language is set from STT (resolved via `resolveCallLanguage`),
  not from the language of the model's reply — the LLM override was
  removed. The language is remembered for the whole call, and TTS
  maps hi / hinglish → `hi-IN`, en → `en-IN`.
- If detection is uncertain (STT confidence < 0.75, no signal in the
  transcript, or STT and transcript disagreeing across families),
  the caller is asked once — "Aap Hindi mein baat karna pasand
  karenge ya English mein?" — and the answer is remembered. It is
  never asked twice: an unclear answer keeps the best guess and
  marks the language confirmed so the question does not loop.

### 3. Clarification escalation (`6ebc1b1`)

- `server/src/ws/clarification.ts` (new): pure, tested helpers —
  `getClarificationPrompt`, `shouldEscalate`,
  `interpretEscalationAnswer`, `MAX_CLARIFY_ATTEMPTS = 3`.
- Low-confidence turns now escalate: 1st "dobara boliye?", 2nd "thoda
  dheere aur phone paas rakhkar boliye", 3rd an offer of human help.
  Accepting the offer with no contact configured says so honestly
  ("abhi kisi parivar wale ka number set nahi hai") and ends
  politely — no contact is invented, and the issue is never pretended
  resolved. Declining continues the call. An unclear answer is
  treated as a fresh question.

### 4. Repeat and simplify (`d213aaa`)

- `server/src/ws/intents.ts` (new): pure, tested intent helpers —
  `isEndRequest`, `isRepeatRequest`, `isSimplifyRequest`,
  `getLastModelAnswer`. Simplify wins over repeat: "dobara samjhao"
  rephrases, "dobara batao" repeats verbatim.
- `server/src/pipeline/llm.ts`: `simplifyLastAnswer` asks Gemini to
  rephrase the last answer in at most 2 very short sentences, everyday
  words, in the caller's language, adding no new information. On any
  failure it returns the original answer, so the caller still hears a
  repeat instead of an error.
- The system prompt's max-3-sentences rule is unchanged.

### 5. Confirm before saving a reminder (`5aac358`)

- `server/src/ws/sessionManager.ts`: sessions now hold a
  `pendingReminder` (null until a reminder is extracted).
- `server/src/ws/voiceHandler.ts`: a reminder is no longer saved on
  extraction. It is read back ("8 baje dawai? Haan ya na boliye"),
  held as pending, and saved only when the caller says yes on the
  next turn; a no discards it politely, an unclear answer re-asks the
  confirmation. The IST → UTC conversion now lives in
  `saveReminderToDb`, used only on confirmation.
- Turn ordering in the handler, so answers are never misread:
  end > simplify > repeat > reminder confirmation > normal question.
  "samajh nahi aaya" while a reminder is pending simplifies the
  confirmation instead of being misread as a "no".

## 2. Language handling

| Caller speaks | Detected as | STT hint | TTS voice |
|---|---|---|---|
| Devanagari Hindi | `hi` | `hi-IN` | `hi-IN` |
| Hinglish (Roman Hindi) | `hinglish` | `hi-IN` | `hi-IN` |
| Bhojpuri-influenced Hindi | `hinglish` | `hi-IN` | `hi-IN` |
| Maithili-influenced Hindi | `hinglish` | `hi-IN` | `hi-IN` |
| Indian English | `en` | `en-IN` | `en-IN` |
| Code-switched Hindi/English | `hinglish` | `hi-IN` | `hi-IN` |
| No detectable signal | `unknown` | configured default | `hi-IN` |

Hindi and Hinglish are one family for speech: both use the Hindi
voice and STT language on the current models. Regional-influenced
Hindi is never rejected as "unknown" — it resolves to `hinglish`.

## 3. Test matrix

Unit-tested in this phase (66 tests, no live calls):

- Slow speaker / repeater: repeat verbatim, simplify on request,
  1.5 s end-of-speech and 8 s silence handling unchanged from Phase 0.
- Code-switching: "Mujhe bank ka balance check karna hai, but
  application open nahi ho raha" → `hinglish`.
- Noise / low confidence: 3 escalating prompts, then the human-help
  offer; accept / decline / unclear answers all covered.
- Low confidence with no transcript: repeat prompt, not the language
  question — the language question is only asked on a real transcript.
- Reminder confirm / reject / unclear, and the confirmation message
  in Hindi and English, including daily repetition.
- Language ask-once: the ask, the answer in Hindi / English / Hinglish,
  and an unclear answer that never loops the question.

## 4. Still needs live testing (not this sandbox)

- Streaming STT with real accents — the v2 REST call is one-shot;
  streaming is a Saaras v4 change, not done here.
- Real phone call through Exotel — needs Phase 1 (JSON protocol)
  first, then a live call in Hindi, Hinglish and English.
- Real Bhojpuri / Maithili speakers — the word lists are a heuristic;
  only live calls will show what they miss.
- `simplifyLastAnswer` against live Gemini — the fallback (repeat the
  original) is tested by design, the live rephrase is not.
- Reminder confirmation end-to-end — needs a live call and Supabase;
  the save path is covered only up to the database call.

## 5. Explicitly deferred

- **Phase 3 — trusted contacts:** the human-help offer and the
  "no contact configured" message are built; the contacts table,
  `/api/contacts`, and actually connecting a family member are not.
- **Phase 4 — reminder list / cancel by voice:** confirmation covers
  creating a reminder; listing or cancelling one by voice is not built.
- **Phase 1 — Exotel JSON protocol:** still open; nothing in Phase 2
  depends on it, and nothing in Phase 2 breaks it.
