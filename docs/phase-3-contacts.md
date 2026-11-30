# Phase 3 — Safety and trusted-contact escalation

**Branch:** `phase-3-contacts` (from `dev` `e96fbfa`, the Phase 1 merge)
**Date:** 25 Nov 2026
**Scope:** trusted contacts, and a real escalation path when the
assistant cannot help — after 3 failed understandings, or on an
emergency. No dashboard changes, no new providers, no change to
the Phase 1 Exotel protocol or the Phase 2 language logic.

**Verification:** `npx tsc --noEmit` clean in `server/`;
`NODE_ENV=test npx vitest run` green — 118 tests (97 before, +21
new: 7 contacts, 11 transfer, 3 safety). Smoke-tested with test
keys: OTP and emergency transcripts on `/api/voice/respond` get
the warning with no LLM call and no digits echoed;
`/api/contacts` without an API key is 401. No live Exotel call
was made in this phase; transfer and outbound calls need the
Exotel setup in §3.

**Protocol source:** Exotel, "Third Party Voicebot Integration"
(ECC 6X), https://docs.exotel.com/harmony/third-party-voicebot-integration
(transfer steps, response table, session_end).

## 1. What changed, per feature

### 1. Trusted contacts (`ccce20a`)

- `server/src/db/migrations/002_contacts.sql` (new): `contacts`
  (name, phone, relationship, priority 1–10, consent,
  user_phone_masked). The caller's number is stored masked
  only; the contact's raw number is stored (escalation has to
  call it) but is **never returned by the API** — responses
  carry `phone_masked` only.
- `server/src/db/contacts.ts` (new): phone normalisation
  (10–13 digits), pure create/update validators, `toPublicContact`,
  `getTopTrustedContact` (consent=true, lowest priority first).
  DB failures return null/[] — they never crash a call.
- `server/src/routes/contacts.ts` (new): `GET /api/contacts`
  (filter by `user_phone_masked`), `POST`, `GET /:id`, `PATCH`,
  `DELETE` — all behind the `/api` API key. A contact is added
  for an elderly caller by their phone; only consent=true
  contacts are ever used for escalation.

### 2. Transfer and session_end (`847217d`)

- `server/src/ws/exotelTransfer.ts` (new): parse a
  `call_setup_url` reply into the transfer and session_end
  URLs + bearer tokens (valid 6 hours); build the transfer JSON
  (`intent`, `language`, `summary`, `verified: false` — HelloHelp
  never verifies identity; the summary is the caller's own
  words, truncated to 200 chars, never a phone number or OTP);
  `requestTransfer` with Exotel's exact retry rules — retry
  once on timeout only, "Duplicate Request" counts as accepted,
  401/403 and "voicebot inactive" are not retried;
  `sendSessionEnd` (`POST { call_sid, status: "Completed" }`,
  best-effort). Tokens are never logged; nothing here throws.
- `voiceHandler.fetchCallSetup` now stores the session_end
  URL/token alongside the transfer URL/token.

### 3. Escalation flow (`710d7d8`)

- Emergency: the 112 advice is spoken, then the human-help
  offer is made once ("Kya main kisi parivar wale ko jod dun?").
  **The AI chat does not resume after this offer** — a decline
  or an unclear answer ends the call politely. An accept
  escalates (below).
- After 3 failed understandings, the existing human-help offer
  now escalates for real, in order:
  1. **Exotel agent transfer** — POST the transfer URL with
     intent `human-help` (or `emergency`). On 2xx the
     WebSocket stays open and Exotel sends `stop` when the
     agent joins; the bot speaks nothing more and never calls
     the transfer API twice.
  2. **Outbound call to the top trusted contact** — the
     contact hears a generic message ("HelloHelp se call hai…
     kripya unhe turant call kijiye") and is asked to call
     back; the caller is told "<name> ko call kar diya hai".
  3. **Nothing available** — the honest no-contact message,
     then a polite goodbye. No contact or agent is ever invented.
- `session_end` is sent best-effort, once per call, on `stop`,
  close and error — never delaying hang-up.
- `GET /exotel/reminder-flow/:reminderId` is now mounted
  (it was defined but never mounted, so Exotel's fetch 404'd)
  and `GET /exotel/escalation-flow` is added for the
  trusted-contact call.

### 4. Safety hardening (`de5e6bd`)

- `/api/voice/respond` runs `checkSafety` before Gemini, so
  an emergency / OTP / scam transcript never reaches the LLM
  there either.
- Only an emergency ends the call (`shouldEndCallAfterSafety`).
  OTP / scam warnings stop that topic and never ask for or
  repeat an OTP, but do not hang up — the keyword patterns are
  broad, and a false positive (e.g. "KYC kya hota hai?") must
  not end a call. Medicine questions still get the disclaimer
  and doctor referral, never a dose.
- Tests: `server/tests/contacts.test.ts` (7),
  `server/tests/transfer.test.ts` (11, with a mocked fetch),
  `server/tests/safety.test.ts` (+3, including an OTP with
  digits that must not appear in the reply).

## 2. How escalation is tested (controlled test)

1. Add a contact (consent=true, priority 1) for the caller's
   number via `POST /api/contacts` — check the response has
   no raw phone number.
2. Emergency: say "seene mein dard ho raha hai" → 112 advice,
   then the offer. Say "haan" → transfer is requested (or the
   contact is called if no transfer URL exists). Say "nahi" →
   polite goodbye, no further chat.
3. Misunderstandings: mumble / stay silent 3 times → the
   human-help offer, then "haan" escalates the same way.
4. OTP: say "mera OTP 482917 hai" → warning only, the digits
   are never repeated, and the assistant never asks for the OTP.

## 3. Exotel setup needed for a live escalation

- The Voicebot node and a Transfer to Campaign flow that reads
  the `intent` field (`emergency`, `human-help`,
  `trusted-contact`) to pick the campaign/queue — agreed with
  Exotel during onboarding. Without it, a transfer request has
  nowhere to route to and the fallback (trusted-contact call)
  is used instead.
- A trusted contact with consent=true for the caller, added
  via `/api/contacts`, for the outbound-call fallback.
- Note on `session_end`: the Exotel docs page states the POST
  to the session_end URL with its bearer token and body
  `{ call_sid, status: "Completed" }`. It is sent best-effort
  here; if ECC rejects it in live testing, the call still ends
  cleanly — only the log will show it.

## 4. Explicitly deferred

- **Phase 4 — reminders / schemes:** reminder confirmation
  is unchanged; listing or cancelling a reminder by voice is
  not built here.
- **Phase 5 — dashboard:** contacts are managed via the API
  only; the React dashboard does not manage them yet.
- **Bridging the contact into the live call:** Exotel's
  Voicebot transfer routes to an agent queue, not to an
  arbitrary phone number. The trusted-contact path is therefore
  a separate outbound call with a callback request, not a
  three-way bridge — bridging would need an Exotel flow the
  account does not have today.
