# HelloHelp — Implementation Plan

**Product:** Elderly-first AI phone assistant for India — no app, no typing, no menus. Just call and talk.
**Product promise:** One Call. Someone Listens. Someone Helps.
**Repo:** `mas173/helloHelp`, branch `main`, HEAD `101cae3` (22 Nov 2026)
**Stack:** Exotel (telephony) · Sarvam AI Saaras (STT) · Google Gemini (reasoning) · Sarvam AI Bulbul (TTS) · Node.js + Express · WebSocket · Supabase / PostgreSQL · React (dashboard, future)

---

## 1. Where the repo already is

Already built (46 files, commit `101cae3`):

- Inbound voice loop on `/ws/voice`: greeting, RMS voice detection, 1.5s end-of-speech, 8s silence prompt, repeat / goodbye handling, last-6-turns history (`server/src/ws/voiceHandler.ts`, `server/src/ws/sessionManager.ts`)
- Sarvam Saaras STT + Bulbul TTS, Gemini for answers, Supabase for schemes / calls / reminders (`server/src/pipeline/stt.ts`, `tts.ts`, `llm.ts`, `server/src/db/`)
- Safety keyword checks: emergency, OTP, scam, medicine disclaimer (`server/src/pipeline/safety.ts`)
- Reminders: Gemini extraction, Supabase storage, node-cron scheduler, Exotel outbound call + TwiML flow, +5 min retry (`server/src/reminders/`)
- Browser `/demo`, admin page, `/api/reminders`, `/api/calls`, `/health`, Render + Docker setup (`infra/render.yaml`, `Dockerfile`, `docker-compose.yml`)

Not built yet — the gaps this plan closes:

- No trusted contacts at all — no `contacts` table, no `/api/contacts`, no escalation call
- No `/api/call/incoming`, `/api/call/events`, `/api/voice/session`, `/api/voice/transcribe`, `/api/voice/respond`, `/api/voice/speak` — the routes proposed in the build prompt §7 do not exist as named
- Language is hardcoded in places: STT always `hi-IN`, TTS only `hi-IN` / `en-IN`, language detection is a word-list heuristic
- Gemini is pinned to `gemini-1.5-flash` in `llm.ts`, an old model line
- Reminder time bug: `voiceHandler.ts` stores the extracted `HH:MM` IST string straight into `remind_at_utc` — the comment says the caller should convert it, nobody does
- Local copy caveat: `server/tests/safety.test.ts` in the local checkout differs from GitHub (1,108 bytes vs 1,065) — an OTP test value was replaced in transit by a credential placeholder during the file fetch. Restore that line from a real git checkout before running tests.

## 2. Architecture

```
Ordinary phone
  → Exotel Voicebot applet (bidirectional WebSocket)
  → HelloHelp server /ws/voice
  → Sarvam Saaras STT
  → Safety check
  → Gemini
  → Sarvam Bulbul TTS
  → audio back down the same WebSocket → caller
Supabase / PostgreSQL alongside for sessions, schemes, reminders, contacts, call summaries.
```

Call flow (build prompt §3): incoming call → auto-answer + greeting, no IVR menu → detect Hindi / Hinglish / English, remember it for the call → listen, transcribe, identify intent → answer one step at a time, confirm important actions → follow-ups in context, repeat / simplify on request → "Kya aapko kisi aur cheez mein madad chahiye?" → polite goodbye.

Exotel's bidirectional Voicebot applet is real: Exotel sends caller audio and the endpoint returns audio on the same WebSocket. But its protocol is JSON text messages with base64 16-bit PCM, not the raw binary PCM frames the current `voiceHandler.ts` expects, with chunks 3.2 KB–100 KB, in multiples of 320 bytes. On ECC 6X, Exotel calls the bot's HTTPS endpoint first and expects a JSON reply naming the `wss://` URL, with only letters and digits in the path. The applet may not be available by default on all accounts — confirm with Exotel / the account manager.

Sources:
- Exotel Voicebot / Stream docs: https://docs.exotel.com/harmony/third-party-voicebot-integration
- Exotel developer docs: https://developer.exotel.com/docs/agentstream/stream-voicebot-applet

## 3. Phase 0 — Verify before writing code (1–2 days)

- Confirm on the Exotel account: Voicebot applet available, ECC 6X or classic App Bazaar, which region (`api.exotel.com` vs `api.in.exotel.com`), virtual number assigned, KYC done. Get the exact bot-endpoint contract in writing.
- Confirm Sarvam + Gemini model names on the day of building: current code uses Saaras `v2`, Bulbul `v1`, Gemini 1.5-flash. Sarvam now lists Saaras v4 with streaming WebSocket and Bulbul v3 / v4 Flash, and Gemini's current Flash line is 3.6 / 3.7 / 3.8, not 1.5. Pin versions only after checking the provider docs that day.
- Fix the local copy first: restore `server/tests/safety.test.ts`, fix the `require()` in `server/src/index.ts` for the voice handler, and fix the reminder IST → UTC conversion.
- Costs (checked 22 Nov 2026 — re-check at build time, prices change):
  - Sarvam STT ₹0.49/min and Bulbul v3 ₹3 per 1,000 characters pay-as-you-go, ₹100 free credits on signup. Bulbul v4 Flash ₹1 per 1,000 characters. Source: https://www.sarvam.ai/api-pricing
  - Gemini Flash $0.75 / $3.75 per 1M input / output tokens through 31 Dec 2026, then $1.50 / $7.50 from 1 Jan 2027.
  - Supabase free: 500 MB DB, 5 GB egress, pauses after 1 week idle; Pro $25/mo.
  - Exotel call / number pricing was not in the docs checked — get it from the account before budgeting.
  - Roughly, a 5-minute call is ~₹2.45 STT + ~₹2 TTS + pennies of Gemini, plus Exotel.
- **Exit:** a one-page decisions doc — Exotel flow confirmed, model names pinned, cost per minute written down, and `npm test` green on the restored copy.

## 4. Phase 1 — Make a real phone call work end-to-end

- Add the Exotel bot endpoint: `GET /bots/hellohelp/<call-token>` returning `{ "url": "wss://…" }`, then rewrite `/ws/voice` to speak Exotel's JSON protocol: `connected`, `start`, `media` (base64 PCM in), `media` (base64 PCM out), `stop`, `dtmf`.
- Keep the existing VAD loop, but feed it decoded PCM, send TTS back in compliant chunk sizes, and handle Exotel disconnect / failure branch to a polite message, not a hang.
- Add the missing §7 routes as thin wrappers over the existing pipeline, so the demo and dashboard can use them: `/api/call/incoming`, `/api/call/events`, `/api/voice/session`, `/api/voice/transcribe`, `/api/voice/respond`, `/api/voice/speak`.
- **Exit:** call the Exotel number from an ordinary phone, get the greeting, ask one question in Hindi, get a spoken answer, say goodbye, call ends politely. Latency target to measure here, not guess: first spoken reply under ~3s after end of speech.

## 5. Phase 2 — Elderly-first language and conversation

- STT: move from one-shot REST with hardcoded `hi-IN` to streaming Saaras with auto language detection and codemix mode, so Hindi / Hinglish / English and Bhojpuri- / Maithili-influenced Hindi aren't forced into formal Hindi. Keep the 0.6 confidence threshold, but log language + confidence per turn.
- Conversation: remember language per session (already in `sessionManager`, wire it through properly), one instruction at a time, max 3 short sentences from Gemini, explicit confirm-before-action for anything important, repeat-and-simplify on "samajh nahi aaya" / "dobara batao" — most of this is already in the system prompt, test it rather than rewriting it.
- Pauses and noise: keep 8s silence wait, 2 gentle prompts then goodbye as now, but raise clarification to 3 attempts before offering human help, per build prompt §4. Don't cut off slow speakers — endpoint detection stays at 1.5s silence, with barge-in only when the user actually speaks over the assistant.
- Personality: warm, patient, respectful, "aap" forms, moderate speed, no jargon, no long explanations. Opening: "Namaste! Main aapka digital sahayak hoon. Aap mujhse kisi bhi tarah ka sawaal pooch sakte hain. Bataiye, main aapki kya madad kar sakta hoon?"
- **Exit:** 10 scripted test calls pass in Hindi, Hinglish and English, including a slow speaker, a repeater, and a code-switched sentence like "bank ka balance check karna hai, but application open nahi ho raha".

## 6. Phase 3 — Safety and trusted-contact escalation

- Harden what's keyword-only today: emergency → stop the AI flow, say call 112, and end; OTP / scam → warn and stop, never ask for the code; medicine dosage → disclaimer + doctor referral, never a dose.
- Build the missing piece: `contacts` table (name, phone, relationship, consent, priority), `/api/contacts` CRUD behind the admin API key, and an escalation path — after 3 failed understandings, or on emergency, offer "kisi parivar wale ko call karun?" and, on yes, place an Exotel outbound call to the trusted contact with the call context, or bridge them in if Exotel supports it on the account.
- Never execute an important action based on uncertain speech; repeat the interpreted information back for confirmation first.
- **Exit:** controlled test — emergency phrase triggers 112 advice and no further AI chat; 3 misunderstandings trigger the family-contact offer; an OTP mention never leads to the assistant asking for or repeating the OTP.

## 7. Phase 4 — Reminders, schemes, and everyday answers

- Fix the IST → UTC bug, add explicit confirmation ("8 baje dawai? Haan ya na boliye") before saving, keep the +5 / +10 min retry and missed marking, and add cancel / list by voice.
- Schemes: keep the rule that scheme answers come only from the Supabase `schemes` table, never model memory — seed it with 5–10 real schemes with helpline + source URL, and add a "don't know" path that says so instead of inventing.
- Add a small grounded info source for everyday questions (UPI steps, pension status guidance, helplines) as curated text, not live scraping.
- **Exit:** "raat 8 baje dawai yaad dilana" → confirmed, saved, outbound call fires at 8pm IST, retry works on no-answer; a scheme question returns the DB answer with helpline.

## 8. Phase 5 — Caregiver dashboard and observability

- Build the React dashboard on top of `/api/calls` and `/api/reminders` (already there): call list with masked numbers, duration, language, safety flag, reminder status, trusted contacts management. No raw transcripts in the UI, no audio stored.
- Add call logging, per-call cost logging (STT minutes, TTS chars, Gemini tokens), alerts on STT / TTS / Gemini failures, and a 90-day retention job for call summaries — the README claims this, no code does it yet.
- Privacy: masked phones everywhere, consent flag on users, no sensitive data retained unnecessarily.
- **Exit:** a caregiver can see yesterday's calls and reminders, add a trusted contact, and see cost per call — without seeing a full transcript.

## 9. Phase 6 — Test like an elderly user, then pilot

- Test matrix, not vibes: Bihar / eastern Hindi accents, Bhojpuri- and Maithili-influenced Hindi, slow speech, long pauses, background TV / traffic noise, low-volume phone, repeated questions, Hinglish code-switching.
- Run the acceptance list as a checklist (build prompt §9): ordinary phone call, auto-answer, no menu, Hindi / Hinglish / English understood, spoken reply, follow-ups, repeat + simplify, noise → clarification, no invented answers, polite ending, escalation in a controlled test.
- Pilot with 3–5 real elderly users + a family member present, 1 week, daily review of failed turns. Fix the top 3 failure modes before widening.
- **Exit:** pilot log with pass / fail per acceptance item, and a go / no-go for a wider rollout.

## 10. Phase 7 — Deploy and harden

- Deploy on Render Starter ($7/mo in the README, free tier sleeps) or Railway, with `BASE_URL` public, WSS reachable, env vars in the dashboard only, never in frontend code. Supabase Pro before launch if you can't live with the 1-week pause.
- Rate limiting, API-key auth on `/api/*` (already there), Exotel webhook verification, cost caps / alerts on Sarvam + Gemini, and a runbook for Exotel / Sarvam outages.
- **Exit:** deployed URL, health check green, a test call from a real phone works on the deployed build, and cost per day is visible.

## 11. Suggested order if time is short

Phase 0 → 1 → 2 → 3 → 4, in that order. Phase 5 dashboard can slip after the pilot; Phases 3 and 4 must not slip, they're in the acceptance criteria.

## 12. Environment variables

See `.env.example` in the repo root. Required: `SARVAM_API_KEY`, `GEMINI_API_KEY`, `EXOTEL_SID`, `EXOTEL_TOKEN`, `EXOTEL_SUBDOMAIN`, `EXOTEL_CALLER_ID`, `EXOTEL_APP_ID`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `BASE_URL`, `API_KEY`. Keep all credentials in environment variables, never in frontend code.

## 13. Local development

```bash
git clone <repo>
cd helloHelp
cp .env.example .env
# Edit .env with your keys
npm install
npm run dev
# Server: http://localhost:3000
# Demo:   http://localhost:3000/demo
# Health: http://localhost:3000/health
```

Tests: `cd server && npx vitest run`
