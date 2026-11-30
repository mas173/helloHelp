# Phase 1 — Real phone call end-to-end (Exotel JSON protocol)

**Branch:** `phase-1-exotel` (from `dev` `668ad62f`, the Phase 2 merge)
**Date:** 25 Nov 2026
**Scope:** make the existing voice loop speak Exotel's protocol, so a
real phone call can reach it. No new STT/TTS/LLM providers, no
trusted contacts, no dashboard changes. All Phase 2 language,
clarification, intent and reminder-confirmation logic is unchanged
and still works on transcripts and session state.

**Verification:** `npx tsc --noEmit` clean in `server/`;
`NODE_ENV=test npx vitest run` green — 97 tests (66 before, +31
new: 21 Exotel protocol, 10 §7 route validators).
Smoke-tested with test keys: bot endpoint replies 200 with a
`wss://` URL (400 on a bad token), and a full Exotel WebSocket
flow — `connected` → `start` → `media` → `dtmf` → `stop` — runs
and closes on `stop`. TTS returns 403 with the dummy test key,
as expected in the sandbox; a live call needs real Sarvam/Gemini
keys and the Exotel setup below.

**Protocol source:** Exotel, "Third Party Voicebot Integration"
(Harmony CX, ECC 6X), https://docs.exotel.com/harmony/third-party-voicebot-integration
(updated 19 Nov 2026, read 25 Nov 2026).

## 1. What changed, per feature

### 1. Bot endpoint and protocol helpers (`2ee8e9b`)

- `server/src/ws/exotelProtocol.ts` (new, pure, tested): parse and
  build Exotel JSON messages (`connected`, `start`, `media`,
  `dtmf`, `mark`, `stop`, `clear`); decode base64 16-bit PCM;
  chunk outgoing PCM to 3.2 KB, each chunk a multiple of 320
  bytes, padding the last chunk with silence; build the
  `wss://` URL from `BASE_URL`.
- `server/src/ws/exotelTokens.ts` (new): short-lived (10 min),
  one-use, alphanumeric per-call tokens, in memory, never logged.
- `server/src/routes/exotelBot.ts` (new): `GET
  /bots/hellohelp` generates a token, `GET
  /bots/hellohelp/<token>` registers the token Exotel's path
  carries. Both reply `{ "url": "wss://<host>/ws/voice/<token>" }`.
  A non-alphanumeric token is 400. Only `hellohelp` is a bot-id;
  anything else is 404. Mounted at `/bots` with no API key —
  Exotel calls it directly.
- `server/src/index.ts`: the WebSocket server now accepts
  `/ws/voice/<token>` as well as `/ws/voice`; other paths are
  closed with 1008.
- `server/src/config.ts`, `.env.example`: `EXOTEL_BOT_ID`
  (default `hellohelp`).

### 2. `/ws/voice` speaks Exotel JSON (`6c7e8d7`, fixed in `45c7ee3`)

- The demo binary-PCM path is unchanged: `/ws/voice?callId=…
  &phone=…` still works for the browser demo.
- Exotel mode (`/ws/voice/<token>`, token consumed once on
  connect, 1008 if invalid/expired): the session is **not**
  created on connect. It is created on the `start` event, from
  `start.call_sid` (callId), `start.from` (phone) and
  `start.stream_sid`. The greeting then plays, with a `mark`
  (`greeting-done`) after it.
- `media` in: base64 PCM is decoded and fed to the existing VAD
  loop (1.5 s end-of-speech, 8 s silence, repeat/goodbye). `media`
  out: TTS PCM is sent as JSON `media` messages, chunked per §1.
- `dtmf`: logged; if the bot is speaking it barges in (and sends
  `clear`). `mark`: logged. `stop`: the call is saved, the
  session deleted and the socket closed at once — the transfer
  API is never called after `stop`.
- `start.custom_parameters.call_setup_url` is called best-effort
  (`POST {}`, 5 s timeout) and its transfer URL/token stored for
  Phase 3. A failure never fails the call.
- Sample rate: 8000 Hz is assumed by STT/TTS. Any other rate in
  `start.media_format.sample_rate` is warned, not failed — agree
  8000 Hz in the Exotel setup.
- Two bugs the smoke test found, fixed in `45c7ee3`:
  - Barge-in fired on silence frames, aborting every greeting
    (Exotel streams continuously). Barge-in now requires RMS
    above the silence threshold — real speech only.
  - Awaiting the Supabase save on `stop`/`close` left the
    socket open after `stop`. The save is now fire-and-forget;
    `stop` closes at once.

### 3. §7 API routes (`2ca4eab`)

- `server/src/routes/voice.ts` (new, behind the `/api` API key):
  `POST /api/call/incoming`, `POST /api/call/events`,
  `GET /api/voice/session` and `/:callId`, `POST
  /api/voice/transcribe`, `POST /api/voice/respond`,
  `POST /api/voice/speak`. All are thin wrappers over the
  existing pipeline (STT, Gemini, TTS, sessionManager).
- `POST /api/call/incoming` records an expected call and
  returns its callId and the bot endpoint — it does **not**
  place a call; Exotel/ECC does that. `/api/voice/session`
  returns masked metadata only, never transcripts.
  `/api/voice/speak` returns base64 16-bit PCM at 8000 Hz.
  Validators are pure and unit-tested; provider failures are
  502, bad input is 400.

### 4. Tests (`e4be533`)

- `server/tests/exotel.test.ts` (21 tests): token rules, bot
  URL building, parsing every Exotel event, outbound
  media/mark/clear round-trip, chunking rules, one-use tokens.
- `server/tests/voiceApi.test.ts` (10 tests): all §7 validators.

## 2. Exotel setup (for the live call)

1. Deploy with a public `https://` `BASE_URL` and real
   `SARVAM_API_KEY`, `GEMINI_API_KEY`, `EXOTEL_*`, Supabase keys.
2. Give Exotel the bot endpoint:
   `https://<your-host>/bots/hellohelp` (letters and digits only
   in the path). Agree sample rate **8000 Hz**.
3. Exotel points the Voicebot node at that URL and routes the
   test number to it, with a failure branch (agent queue or
   message) for when the bot cannot be reached (~10 s).
4. Live test: call the Exotel number from an ordinary phone,
   get the greeting, ask one question in Hindi, get a spoken
   answer, say goodbye, call ends politely. Measure the first
   spoken reply after end of speech — target under ~3 s.

## 3. Still needs live testing (not this sandbox)

- A real call through Exotel (needs the setup above, real keys,
  and a test number — none of these are in this repo).
- Latency end-to-end, and greeting/TTS audio quality on a real
  phone line (the sandbox only proves the JSON framing).
- `call_setup_url` against a real ECC host (in the sandbox it
  is never called with a real URL; the best-effort path is
  untested against ECC).

## 4. Explicitly deferred

- **Phase 3 — transfer / trusted contacts:** the transfer URL
  and token from `call_setup_url` are stored, but no transfer
  is ever requested, and there is no `session_end` POST yet —
  its exact body is part of Phase 3, and a wrong call would be
  worse than none. Closing the WebSocket ends the call; ECC
  hangs up the caller.
- **Streaming STT:** still one-shot REST (Phase 0/2 design);
  Saaras v4 streaming is a later change, not this phase.
- **Sample rates other than 8000 Hz:** warned, not supported.
