# Phase 0 — Verification Record

**Branch:** `phase-0-verification` (from `main` `2097de1`)
**Date:** 22 Nov 2026
**Scope:** verify the providers and fix the known local defects before any new
feature work. No live provider calls were made in this phase — there are no
live keys in this environment, and tests run with `NODE_ENV=test` dummy keys
(see `server/src/config.ts` test defaults).

## 1. Exotel — what is verified in the docs

- **Voicebot applet (bidirectional):** Exotel streams caller audio to the bot
  over a WebSocket and the bot returns audio on the same connection, which
  Exotel plays to the caller. This is the correct applet for HelloHelp — not
  the unidirectional Stream applet (transcription/monitoring only).
- **Stream protocol (JSON messages, not raw PCM):** each call is one WebSocket
  carrying JSON text messages both ways. Events: `connected`, `start`
  (stream metadata + call context), `media` (caller audio in, bot audio out),
  `dtmf`, `stop`. Audio is 16-bit linear PCM, mono, little-endian, base64 in
  the `payload` field.
- **Audio format:** 8,000 Hz default (16,000 / 24,000 Hz by agreement).
- **Chunk sizes:** minimum 3.2 KB (100 ms), maximum 100 KB, always a multiple
  of 320 bytes. Smaller chunks risk distortion; larger chunks cause timeouts.
- **ECC 6X bot endpoint:** Exotel calls the bot's HTTPS endpoint (GET, no
  body) and expects HTTP 200 with JSON naming the WebSocket URL for the call:
  `{ "url": "wss://<host>/<path>" }`. The `/bots/<bot-id>/` path segment is
  required and only letters and digits (A–Z, a–z, 0–9) are allowed in the bot
  id and the rest of the path — no `-` or `_`, or Exotel will not open the
  WebSocket. Per-call tokens go in the path, not the query string.
- **Caller ID (From number) to use:** `08047291228` — the landline ExoPhone
  on account `shershahengineeringcollege1`, linked to the landing-flow app.
  Do not use the shared Exotel trial number as the From number.

### Known gap — Phase 1 work, not Phase 0

The current `/ws/voice` handler (`server/src/ws/voiceHandler.ts`) expects raw
binary PCM frames on the WebSocket. Exotel sends JSON `media` messages with
base64 audio. Adapting the handler to the Exotel JSON protocol, plus the
HTTPS bot endpoint above, is Phase 1. Nothing in Phase 0 pretends this is
done.

### Still needs the user (Exotel account)

- [ ] Voicebot applet available on this account (it may not be enabled by
      default — ask Exotel / the account manager if it is missing).
- [ ] ECC 6X environment confirmed, or classic App Bazaar flow confirmed.
- [ ] Region: `api.exotel.com` vs `api.in.exotel.com` (Mumbai instance).
- [ ] Virtual number assigned to the Voicebot app; caller ID `08047291228`
      confirmed as the From number.
- [ ] KYC completed (required for streaming on live calls).
- [ ] Exotel call + number pricing — not published in the docs checked;
      confirm from the account before budgeting.

## 2. Model versions — decision

Model names are now env-configurable (`SARVAM_STT_MODEL`,
`SARVAM_TTS_MODEL`, `GEMINI_MODEL` in `server/src/config.ts`, documented in
`.env.example`). **Defaults are unchanged in Phase 0** — behaviour does not
change untested:

| Layer | Current default | Verified newer option (not switched to) |
|---|---|---|
| STT | `saaras:v2` | Saaras v4 — streaming WebSocket, 22 Indian languages + English, auto language detection, codemix mode |
| TTS | `bulbul:v1` (speaker `meera`, 8 kHz) | Bulbul v3 — 11 languages, 30+ voices; Bulbul v4 Flash — Hinglish voices, 200+ persona voices |
| LLM | `gemini-1.5-flash` | Gemini 3.6 / 3.7 / 3.8 Flash |

Upgrading a model is a deliberate env change plus a test-call regression
check, in Phase 1/2 — never a silent default change.

## 3. Costs (checked 22 Nov 2026 — re-check at build time)

| Item | Cost |
|---|---|
| Sarvam STT | ₹0.49 / minute, pay-as-you-go; ₹100 free credits on signup |
| Sarvam Bulbul v3 TTS | ₹3.00 / 1,000 characters |
| Sarvam Bulbul v4 Flash TTS | ₹1.00 / 1,000 characters |
| Gemini Flash (3.6 / 3.7 / 3.8) | $0.75 / $3.75 per 1M input / output tokens through 31 Dec 2026, then $1.50 / $7.50 from 1 Jan 2027 |
| Supabase free | 500 MB DB, 5 GB egress, 1 GB file storage, 50,000 MAU; projects pause after 1 week idle; Pro $25/mo |
| Exotel | Pricing to confirm from the account (see §1) |
| Render Starter (deployment) | $7/mo; free tier sleeps on inactivity |

Illustrative 5-minute call (excluding Exotel): ~₹2.45 STT + ~₹2 TTS
(~600 characters at Bulbul v3) + pennies of Gemini ≈ ₹5–7.

## 4. Phase 0 code changes

1. **Safety test fix** (`server/tests/safety.test.ts`): the OTP test line
   contained a credential placeholder after the original digits were
   redacted in transit during the file fetch. The test now triggers
   `otp_warning` on the word OTP alone (no digits), with a comment
   explaining why. Original digits were not invented or restored.
2. **Voice handler loading** (`server/src/index.ts`): lazy `require()` replaced
   with a static ESM import of `handleVoiceConnection`; the try/catch
   fallback that silently rejected voice sessions (1011) is removed. A
   missing handler is now a startup/type error. Heartbeat and graceful
   shutdown unchanged.
3. **Reminder IST → UTC fix** (`server/src/ws/voiceHandler.ts`,
   `server/tests/reminder.test.ts`): the handler stored the extracted IST
   time string straight into `remind_at_utc`, so reminders fired 5h30m
   early. It now converts with the existing `istToUtc()` and stores a UTC
   ISO string. Invalid/empty times are logged and skipped — never saved,
   never crash the call. Tests: `8:00 PM` IST → 14:30 UTC, invalid
   formats throw.
4. **Model names in config** (`server/src/config.ts`, pipeline files,
   `.env.example`): see §2.
5. **This document.**

## 5. Verification checklist

Verified in code (this phase):

- [x] `npx tsc --noEmit` clean in `server/`
- [x] `NODE_ENV=test npx vitest run` green — 17 tests (6 safety, 11 reminder)
- [x] No hardcoded model names outside `config.ts` defaults and `.env.example`
- [x] No `require()` left in `server/src/index.ts`
- [x] No credential placeholder left in `server/tests/safety.test.ts`
- [x] No secrets, SIDs, tokens or keys in code or docs (caller ID only, §1)

Still needs a live environment (not this sandbox):

- [ ] Real phone call through the Exotel number (Phase 1)
- [ ] Sarvam STT/TTS with a live key (Phase 1)
- [ ] Gemini with a live key (Phase 1)
- [ ] Supabase project with migrations applied (Phase 1)
- [ ] Exotel account items in §1
