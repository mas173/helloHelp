# Phase 4 — Reminders, Schemes, and Everyday Answers

**Branch:** `phase-4-reminders` (from `dev` `c3d7608`)
**Date:** 26 Nov 2026
**Scope:** finish the reminder loop by voice (list / cancel), seed the
schemes table with real schemes, and add a grounded source for
everyday questions. No live provider calls were made in this phase;
tests run with `NODE_ENV=test` dummy keys.

**Verification:** `npx tsc --noEmit` clean in `server/`;
`NODE_ENV=test npx vitest run` green — 162 tests (118 baseline
+ 25 reminder manage + 7 schemes + 12 everyday info).

**Already done in earlier phases, not redone here:** IST → UTC
conversion (Phase 0), confirm-before-save — "8 baje dawai? Haan ya
na boliye" (Phase 2), +5 min retry and missed marking in the
scheduler (original code, kept unchanged).

## 1. What changed, per feature

### 1. Cancel / list reminders by voice (`b8e59aa`)

- `server/src/reminders/manage.ts` (new): pure helpers plus thin DB
  access — `listPendingReminders` and `cancelReminder`, both scoped
  to the caller's masked phone number, so a caller can never list
  or cancel another user's reminders. `cancelReminder` only cancels
  a reminder that is still `pending` and returns true only when a
  row was actually cancelled.
- Matching (`matchRemindersForCancel`): by IST time ("raat 8 baje
  wali"), by task words ("dawai wali"), or both. When the caller
  names both a time and a task, both must match — cancelling the
  2 pm dawai when they said 8 pm would be worse than asking.
  One match cancels at once; several matches are read back and the
  caller picks one ("pehli wali", "dusri wali", or by task words);
  no match is said honestly ("Aisa koi reminder nahi mila").
- `server/src/ws/intents.ts`: `isListRemindersRequest`,
  `isCancelReminderRequest`. A create request ("dawai yaad dilana")
  is not a list request.
- `server/src/ws/sessionManager.ts`: sessions hold
  `pendingCancelMatches` while the caller is choosing.
- `server/src/ws/voiceHandler.ts`: list / cancel run after the
  pending-reminder confirmation, so a "cancel karo" answer to a
  confirmation still rejects the pending reminder, as in Phase 2.
  The read-back is capped at 5 reminders, with "aur N aur hain"
  when there are more.

### 2. Schemes — seed + don't-know path (`c17f734`)

- `server/src/db/migrations/003_schemes_seed.sql` (new): 7 real
  schemes, idempotent (each row inserts only if the name is not
  already there). Every helpline and source URL was verified
  against an official source on 26 Nov 2026; where no official
  helpline could be verified, helpline is NULL — never invented.
- `server/src/pipeline/llm.ts`: `searchSchemes` now returns
  `{ found, context }` instead of a bare string, `formatSchemeAnswer`
  is a separate tested helper (helpline always included when known),
  and `isSchemeQuestion` decides when a question is about a scheme.
- `server/src/ws/voiceHandler.ts`: a scheme question with no
  matching row takes the don't-know path — "Iske baare mein mujhe
  pakka jaankari nahi hai. Kya main kisi parivar wale ya madad
  karne wale ko call karun? Haan ya na boliye." — and the caller's
  yes/no on the next turn drives the Phase 3 escalation. Scheme
  answers still come only from the schemes table, never from model
  memory.
- Dropped on purpose: Pradhan Mantri Vaya Vandana Yojana (PMVVY).
  It closed to new enrolments on 31 Mar 2023, so offering it to a
  caller asking for a pension would be wrong. Existing PMVVY
  policyholders keep their pension; the seed notes they should ask
  at an LIC branch.

### 3. Grounded everyday answers (`cec7739`)

- `server/src/pipeline/everydayInfo.ts` (new): 6 curated topics as
  fixed text in the repo — UPI payment, pension status, Jeevan
  Pramaan, helplines, lost phone / card, electricity bill. Each
  topic has a Hindi/Hinglish answer, an English answer, keywords,
  and a source note. Nothing is live-scraped and nothing comes
  from model memory.
- `server/src/ws/voiceHandler.ts`: when no scheme matches, the
  curated answer is tried next; only when neither has an answer
  does a scheme question take the don't-know path. An everyday
  question outside the 6 topics (e.g. weather, cricket score)
  returns null and falls through to the normal LLM flow — the
  everyday module never answers what it does not cover.
- The UPI answer warns the caller never to share an OTP or UPI
  PIN with anyone; no topic ever tells the caller to hand one over.

## 2. Reminder voice commands

| Caller says | What happens |
|---|---|
| "meri yaadein batao" / "reminders kya hain" | Pending reminders read back: task + IST time, in their language |
| "dawai wali yaad cancel karo" | Cancels the reminder matching "dawai" |
| "raat 8 baje wali reminder hatao" | Cancels the reminder at 8 PM IST |
| "raat 8 baje dawai wali yaad cancel karo" | Cancels only if both time and task match |
| Several match | Read back, then "Kaunsi wali cancel karun? Pehli ya dusri?" |
| None match | "Aisa koi reminder nahi mila." — nothing cancelled |

## 3. Seeded schemes

| Scheme | Helpline | Source |
|---|---|---|
| Elder Line — National Helpline for Senior Citizens | 14567 | pib.gov.in (MoSJ&E press release) |
| Ayushman Bharat PM-JAY | 14555 | pmjay.gov.in |
| Old Age Pension — NSAP (IGNOAPS) | — (none verified) | nsap.nic.in |
| Senior Citizens Savings Scheme (SCSS) | — (none verified) | indiapost.gov.in |
| Atal Pension Yojana (APY) | 1800 110 069 | pfrda.org.in |
| Rashtriya Vayoshri Yojana (RVY) | — (none verified) | pib.gov.in (MoSJ&E press release) |
| Free Legal Aid for Senior Citizens (NALSA) | 15100 | nalsa.gov.in |

Helplines marked "—" had no official helpline verified on
26 Nov 2026, so the field is NULL rather than invented. The
Elder Line (14567) is the fallback contact route for those
schemes.

## 4. Everyday-info topics

| Topic | What it covers | Source |
|---|---|---|
| UPI payment | How to pay by UPI; money debited but not received; never share OTP/PIN | NPCI / bank safety advice |
| Pension status | Passbook, UMANG app, Jeevan Pramaan every November; Elder Line 14567 | NSAP / Jeevan Pramaan |
| Jeevan Pramaan | Life certificate every November; bank, post office, CSC, or face-auth app | jeevanpramaan.gov.in |
| Helplines | 112, 14567, 15100, 1930, 14555, one line each | Government of India helplines |
| Lost phone / card | Block the card, then the SIM; report fraud on 1930 | Bank / telecom guidance; 1930 |
| Electricity bill | Pay at the board office or CSC; complain at the board office if too high | State electricity board / CSC |

## 5. Test matrix

Unit-tested in this phase (162 tests, no live calls):

- Reminder list: Hindi and English read-back with IST times, daily
  repetition, empty list, cap at 5 with "aur N aur hain".
- Cancel matching: exact (time + task), time-only, text-only,
  multiple matches, no match, bare "cancel karo" with no target.
- Cancel choice: "pehli" / "dusri" / "2" / by task words; unclear
  answers return null instead of guessing.
- Intent detection: list vs create ("yaad dilana" is not a list),
  cancel vs ordinary chat.
- Schemes: answer formatting with and without helpline/source,
  scheme-question detection (Hindi and English), don't-know
  message in both languages (no invented details in it).
- Everyday info: one lookup test per topic, out-of-scope questions
  return null, a vague "kab" question is not answered as pension
  status, and no topic tells the caller to share an OTP or PIN.

## 6. Still needs live testing (not this sandbox)

- Real outbound reminder call at the scheduled IST time, and the
  +5 min retry on no-answer — scheduler code unchanged, untested
  live.
- List / cancel by voice end-to-end on a real call, with real
  elderly speakers (wording varies; "yaad" vs "reminder" vs
  "alarm" may need more phrases).
- Scheme answers against live Supabase after migration 003 is
  applied — the seed has not been run against a real database.
- Real Bhojpuri / Maithili speakers asking about schemes — the
  keyword overlap is English/Hindi-word based.
- Phase 1's live exit test (real phone call, first reply <~3 s)
  is still not done; it is not part of this phase.

## 7. Explicitly deferred

- **Phase 5 — caregiver dashboard + observability:** call/cost
  logging, alerts, 90-day retention, dashboard UI. Reminders and
  contacts are managed via API only so far.
- **Phase 6 — elderly-user test matrix + pilot:** the scripted
  test calls and the 3–5 user pilot, including the Phase 4
  commands above.
- **Phase 1 live exit test:** still open, as noted above.
