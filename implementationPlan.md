# HelloHelp — Implementation Plan

**Product:** Elderly-first AI phone assistant for India — no app, no typing, no menus. Just call and talk.
**Product promise:** One Call. Someone Listens. Someone Helps.
**Repo:** `mas173/helloHelp`, branch `dev`, HEAD `b6de8f0b` (26 Nov 2026, Phase 4 merged)
**Status (26 Nov 2026):** Phases 0–4 are done and merged into `dev` (162 tests, `tsc` clean). Phase 5 is in progress on branch `phase-5-dashboard`. A live phone call end-to-end has still never been made — that is the open exit test for Phase 1 and the precondition for the Phase 6 pilot. `main` is still at its original 3 commits; nothing has been released to `main`.
**Stack:** Exotel (telephony) · Sarvam AI Saaras (STT) · Google Gemini (reasoning) · Sarvam AI Bulbul (TTS) · Node.js + Express · WebSocket · Supabase / PostgreSQL · React (caregiver dashboard)

---

## 1. Where the repo already is (26 Nov 2026)

Already built and merged into `dev` (162 tests, `tsc` clean):

- **Phase 0 (PR #1, 22 Nov):** verification — Exotel Voicebot contract confirmed, provider model names pinned, cost per minute written down (`docs/phase-0-verification.md`).
- **Phase 2 (PR #2, 22 Nov):** elderly-first language — per-call language resolution and memory, ask-once language question, 3-attempt clarification escalation, repeat / simplify, confirm-before-saving a reminder (`docs/phase-2-language.md`). Streaming STT was deliberately *not* done; STT is still one-shot REST on Saaras v2.
- **Phase 1 (PR #3, 25 Nov):** real-call plumbing — Exotel JSON protocol on `/ws/voice`, bot endpoint `GET /bots/hellohelp/<token>`, §7 routes (`/api/call/incoming`, `/api/call/events`, `/api/voice/session`, `/api/voice/transcribe`, `/api/voice/respond`, `/api/voice/speak`) (`docs/phase-1-exotel.md`).
- **Phase 3 (PR #4, 25 Nov):** safety + trusted contacts — `contacts` table + `/api/contacts`, Exotel agent transfer + `session_end`, escalation (emergency / 3 failures → transfer, else outbound call to a trusted contact, else honest no-contact), OTP never echoed (`docs/phase-3-contacts.md`).
- **Phase 4 (PR #5, 26 Nov):** reminders, schemes, everyday answers — list / cancel reminders by voice, 7 real schemes seeded with a don't-know path, grounded everyday answers from a curated source (`docs/phase-4-reminders.md`).
- Inbound voice loop on `/ws/voice`: greeting, RMS voice detection, 1.5s end-of-speech, 8s silence prompt, repeat / goodbye handling, last-6-turns history (`server/src/ws/voiceHandler.ts`, `server/src/ws/sessionManager.ts`)
- Sarvam Saaras STT + Bulbul TTS, Gemini for answers, Supabase for schemes / calls / reminders / contacts (`server/src/pipeline/stt.ts`, `tts.ts`, `llm.ts`, `server/src/db/`)
- Safety keyword checks: emergency, OTP, scam, medicine disclaimer (`server/src/pipeline/safety.ts`)
- Reminders: Gemini extraction, Supabase storage, node-cron scheduler, Exotel outbound call + TwiML flow, +5 min retry (`server/src/reminders/`)
- Browser `/demo`, admin page, `/api/reminders`, `/api/calls`, `/api/contacts`, `/health`, Render + Docker setup (`infra/render.yaml`, `Dockerfile`, `docker-compose.yml`)

Not built yet — the gaps this plan still has to close:

- **No live call ever made:** the Phase 1 exit test (ordinary phone → greeting → Hindi question → spoken answer → polite goodbye, first reply < ~3 s) is still open. No live transfer, no live reminder call, no live scheme answer against real Supabase.
- **Dashboard is broken in places:** the Admin page reads `data.calls` / `data.reminders` but the API returns `{ data, count }`, so it shows nothing; `/api/calls` returns no phone number at all, so the phone column is always "Unknown". No contacts tab, no cost per call, no failure alerts.
- **No cost logging:** nothing records STT minutes, TTS characters or Gemini tokens per call, and the README's cost claims have no code behind them.
- **No retention:** call summaries are kept forever, and full `transcript_turns` are stored in the `calls` table — more sensitive data than the dashboard needs.
- **Models:** Gemini is still pinned to `gemini-1.5-flash` in `llm.ts`, an old model line; STT/TTS are still Saaras v2 / Bulbul v1. Upgrading is an env change, not a silent default change — pin versions only after checking the provider docs that day.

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

## 3. Phase 0 — Verify before writing code (1–2 days) — ✅ Done, PR #1, 22 Nov 2026

What was verified (see `docs/phase-0-verification.md`): Exotel Voicebot flow confirmed, model names pinned, cost per minute written down, `npm test` green on the restored copy. The reminder IST → UTC bug and the `require()` in `server/src/index.ts` were fixed as part of this phase.

- Confirm on the Exotel account: Voicebot applet available, ECC 6X or classic App Bazaar, which region (`api.exotel.com` vs `api.in.exotel.com`), virtual number assigned, KYC done. Get the exact bot-endpoint contract in writing.
- Confirm Sarvam + Gemini model names on the day of building: current code uses Saaras `v2`, Bulbul `v1`, Gemini 1.5-flash. Sarvam now lists Saaras v4 with streaming WebSocket and Bulbul v3 / v4 Flash, and Gemini's current Flash line is 3.6 / 3.7 / 3.8, not 1.5. Pin versions only after checking the provider docs that day.
- Fix the local copy first: restore `server/tests/safety.test.ts`, fix the `require()` in `server/src/index.ts` for the voice handler, and fix the reminder IST → UTC conversion.
- Costs (checked 22 Nov 2026, Gemini re-checked 25 Nov 2026 — re-check at build time, prices change):
  - Sarvam STT ₹0.49/min and Bulbul v3 ₹3 per 1,000 characters pay-as-you-go, ₹100 free credits on signup. Bulbul v4 Flash ₹1 per 1,000 characters. Source: https://www.sarvam.ai/api-pricing
  - Gemini Flash $0.75 / $3.75 per 1M input / output tokens through 31 Dec 2026, then $1.50 / $7.50 from 1 Jan 2027. (Gemini 3.8 Flash is the current Flash line as of 25 Nov 2026; the code still pins `gemini-1.5-flash` — upgrading is an env change, see §1.)
  - Supabase free: 500 MB DB, 5 GB egress, pauses after 1 week idle; Pro $25/mo.
  - Exotel call / number pricing was not in the docs checked — get it from the account before budgeting.
  - Roughly, a 5-minute call is ~₹2.45 STT + ~₹2 TTS + pennies of Gemini, plus Exotel.
- **Exit:** a one-page decisions doc — Exotel flow confirmed, model names pinned, cost per minute written down, and `npm test` green on the restored copy.

## 4. Phase 1 — Make a real phone call work end-to-end — ✅ Done (code), PR #3, 25 Nov 2026; live exit test still open

Built (see `docs/phase-1-exotel.md`): the Exotel bot endpoint, `/ws/voice` speaking Exotel's JSON protocol, and the §7 routes as thin wrappers. 97 tests at merge. **Still open:** the live exit test — call the Exotel number from an ordinary phone, get the greeting, ask one question in Hindi, get a spoken answer, say goodbye, call ends politely. Latency target to measure here, not guess: first spoken reply under ~3s after end of speech.

- Add the Exotel bot endpoint: `GET /bots/hellohelp/<call-token>` returning `{ "url": "wss://…" }`, then rewrite `/ws/voice` to speak Exotel's JSON protocol: `connected`, `start`, `media` (base64 PCM in), `media` (base64 PCM out), `stop`, `dtmf`.
- Keep the existing VAD loop, but feed it decoded PCM, send TTS back in compliant chunk sizes, and handle Exotel disconnect / failure branch to a polite message, not a hang.
- Add the missing §7 routes as thin wrappers over the existing pipeline, so the demo and dashboard can use them: `/api/call/incoming`, `/api/call/events`, `/api/voice/session`, `/api/voice/transcribe`, `/api/voice/respond`, `/api/voice/speak`.
- **Exit:** call the Exotel number from an ordinary phone, get the greeting, ask one question in Hindi, get a spoken answer, say goodbye, call ends politely. Latency target to measure here, not guess: first spoken reply under ~3s after end of speech.

## 5. Phase 2 — Elderly-first language and conversation — ✅ Done, PR #2, 22 Nov 2026

Built (see `docs/phase-2-language.md`): per-call language resolution (no hardcoded `hi-IN`), language memory per session, ask-once language question, 3-attempt clarification, repeat / simplify, confirm-before-saving a reminder. **Deliberately not done:** streaming STT — the v2 REST call is one-shot; streaming is a Saaras v4 change. Live testing with real Bhojpuri / Maithili speakers is still open.

- STT: move from one-shot REST with hardcoded `hi-IN` to streaming Saaras with auto language detection and codemix mode, so Hindi / Hinglish / English and Bhojpuri- / Maithili-influenced Hindi aren't forced into formal Hindi. Keep the 0.6 confidence threshold, but log language + confidence per turn.
- Conversation: remember language per session (already in `sessionManager`, wire it through properly), one instruction at a time, max 3 short sentences from Gemini, explicit confirm-before-action for anything important, repeat-and-simplify on "samajh nahi aaya" / "dobara batao" — most of this is already in the system prompt, test it rather than rewriting it.
- Pauses and noise: keep 8s silence wait, 2 gentle prompts then goodbye as now, but raise clarification to 3 attempts before offering human help, per build prompt §4. Don't cut off slow speakers — endpoint detection stays at 1.5s silence, with barge-in only when the user actually speaks over the assistant.
- Personality: warm, patient, respectful, "aap" forms, moderate speed, no jargon, no long explanations. Opening: "Namaste! Main aapka digital sahayak hoon. Aap mujhse kisi bhi tarah ka sawaal pooch sakte hain. Bataiye, main aapki kya madad kar sakta hoon?"
- **Exit:** 10 scripted test calls pass in Hindi, Hinglish and English, including a slow speaker, a repeater, and a code-switched sentence like "bank ka balance check karna hai, but application open nahi ho raha".

## 6. Phase 3 — Safety and trusted-contact escalation — ✅ Done, PR #4, 25 Nov 2026

Built (see `docs/phase-3-contacts.md`): `contacts` table + `/api/contacts` CRUD, Exotel agent transfer + `session_end`, escalation after 3 failed understandings or on emergency (transfer → outbound call to a trusted contact → honest no-contact), OTP / scam warnings that never ask for or repeat an OTP, medicine disclaimer + doctor referral. 118 tests at merge. **Still open:** a live transfer — needs the Exotel Transfer to Campaign flow reading the `intent` field, plus a consenting trusted contact.

- Harden what's keyword-only today: emergency → stop the AI flow, say call 112, and end; OTP / scam → warn and stop, never ask for the code; medicine dosage → disclaimer + doctor referral, never a dose.
- Build the missing piece: `contacts` table (name, phone, relationship, consent, priority), `/api/contacts` CRUD behind the admin API key, and an escalation path — after 3 failed understandings, or on emergency, offer "kisi parivar wale ko call karun?" and, on yes, place an Exotel outbound call to the trusted contact with the call context, or bridge them in if Exotel supports it on the account.
- Never execute an important action based on uncertain speech; repeat the interpreted information back for confirmation first.
- **Exit:** controlled test — emergency phrase triggers 112 advice and no further AI chat; 3 misunderstandings trigger the family-contact offer; an OTP mention never leads to the assistant asking for or repeating the OTP.

## 7. Phase 4 — Reminders, schemes, and everyday answers — ✅ Done, PR #5, 26 Nov 2026

Built (see `docs/phase-4-reminders.md`): list / cancel reminders by voice (scoped to the caller's number, both time and task must match when both are named), 7 real schemes seeded with helpline + source URL and a don't-know path instead of inventing answers, grounded everyday answers from a curated source (UPI, pension, Jeevan Pramaan, helplines, lost phone/card, electricity bill). 162 tests at merge. **Still open:** the seed migration (003) has not been run against live Supabase, and no live reminder call has been made.

- Fix the IST → UTC bug, add explicit confirmation ("8 baje dawai? Haan ya na boliye") before saving, keep the +5 / +10 min retry and missed marking, and add cancel / list by voice.
- Schemes: keep the rule that scheme answers come only from the Supabase `schemes` table, never model memory — seed it with 5–10 real schemes with helpline + source URL, and add a "don't know" path that says so instead of inventing.
- Add a small grounded info source for everyday questions (UPI steps, pension status guidance, helplines) as curated text, not live scraping.
- **Exit:** "raat 8 baje dawai yaad dilana" → confirmed, saved, outbound call fires at 8pm IST, retry works on no-answer; a scheme question returns the DB answer with helpline.

## 8. Phase 5 — Caregiver dashboard and observability — 🔨 In progress, branch `phase-5-dashboard`, 26 Nov 2026

What Phase 5 is doing (see `docs/phase-5-dashboard.md` when it lands): fix the Admin page (it reads `data.calls` but the API returns `{ data, count }`, and `/api/calls` returns no phone number), add per-call cost logging (STT minutes, TTS characters, Gemini tokens) with cost per call in the dashboard, add trusted-contact management to the dashboard, add failure alerts on STT / TTS / Gemini, and a 90-day retention job for call summaries — including stopping the storage of full `transcript_turns`, which the dashboard never needs.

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

Phase 0 → 1 → 2 → 3 → 4 are done, in that order. Phase 5 (dashboard + observability) is in progress now; Phases 6 (test matrix + pilot) and 7 (deploy + harden) follow. The one thing that must not slip past Phase 5 is the live call test — the pilot in Phase 6 cannot start until a real phone call works end-to-end.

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
