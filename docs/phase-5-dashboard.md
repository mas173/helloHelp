# Phase 5 — Caregiver dashboard and observability

**Branch:** `phase-5-dashboard` (from `dev` `b6de8f0b`, the Phase 4 merge)
**Date:** 26 Nov 2026
**Scope:** make the caregiver dashboard actually work, add per-call
cost logging, failure alerts, and the 90-day retention job. Also
updates `implementationPlan.md` with the latest development status
(Phases 0–4 done). No live provider calls were made in this phase;
tests run with `NODE_ENV=test` dummy keys.

**Verification:** `npx tsc --noEmit` clean in `server/`;
`NODE_ENV=test npx vitest run` green — 176 tests (162 before, +14
new: 7 cost, 4 alerts, 3 retention); `npm run build` in `client/`
passes. Smoke-tested with test keys: `/api/alerts` returns 200
with a key and 401 without; `/health` is green.

## 1. What changed, per feature

### 1. Implementation plan update (`40717c3`)

`implementationPlan.md` was stale — it still described `main` at
`101cae3` and listed gaps that Phases 1–4 had already closed
(§7 routes, contacts, the IST → UTC bug). It now records the real
state at 26 Nov 2026: Phases 0–4 done and merged into `dev` (PRs
#1–#5, 162 tests), Phase 5 in progress, and the remaining gaps —
no live call ever made, the broken Admin page, no cost logging,
no retention, full `transcript_turns` stored in `calls`. Phase 2
is noted as deliberately *not* streaming STT (one-shot REST on
Saaras v2).

### 2. Per-call cost logging (`6ac5032`)

- `server/src/pipeline/cost.ts` (new): estimates the AI cost of a
  call from measured usage — Sarvam STT ₹0.49/min, Bulbul TTS
  ₹3/1,000 chars, Gemini Flash $0.75/$3.75 per 1M input/output
  tokens (through 31 Dec 2026) converted at a fixed, documented
  ₹88/$. These are estimates from published prices, not bills;
  re-check the rates at deploy time. Exotel call charges are **not**
  in the estimate — Exotel pricing was not in the docs checked, so
  the dashboard total is labelled "AI cost", not "total call cost".
- `server/src/pipeline/llm.ts`: `generateResponse` and
  `simplifyLastAnswer` now return Gemini's `usageMetadata` token
  counts when the API reports them.
- `server/src/ws/voiceHandler.ts`: accumulates STT seconds
  (successful transcriptions only), TTS characters (synthesised
  only) and Gemini tokens per call, and `saveCallToDb` stores them
  with `cost_inr` — plus `phone_masked`, which `/api/calls` never
  returned before.
- **Privacy change:** `saveCallToDb` no longer stores full
  `transcript_turns` — the dashboard only ever shows the summary.
  Old rows keep theirs until the retention job clears them.
- Migration `004_costs.sql`: the new columns on `calls`, plus an
  index on `started_at` for the retention job. `/api/calls` returns
  the cost fields and `phone_masked`, never transcripts.

### 3. Failure alerts and retention (`428233c`)

- `server/src/observability/alerts.ts` (new): every STT / TTS /
  Gemini failure that exhausts its retry is recorded in an
  in-memory ring buffer (max 100) and exposed at `GET /api/alerts`
  (recent failures + 24h counts per provider). In-memory only — a
  restart clears the list, and the dashboard says so. Persistent
  alerting (email/SMS) is Phase 7 deploy work.
- `server/src/observability/retention.ts` (new): daily 03:00 job —
  clear `transcript_turns` on calls older than 7 days, delete call
  rows older than 90 days. Reminders, contacts and schemes are not
  touched.
- **Bug fixed while wiring this up:** `startReminderScheduler`
  was defined but never called, so due reminders never fired an
  outbound call. Both jobs now start in `index.ts`, skipped when
  `NODE_ENV=test`.

### 4. Caregiver dashboard (`67fcb76`)

`client/src/pages/Admin.tsx` (rewrite):

- **Fixed two bugs:** the page read `data.calls` / `data.reminders`
  but the API returns `{ data, count }`, so it always showed empty
  tables; and `/api/calls` returned no phone, so the phone column
  was always "Unknown". Both are fixed — calls now show the masked
  phone and a per-call AI cost (hover shows the STT/TTS/Gemini
  breakdown), with a total-cost summary and a safety-flag filter.
- **Contacts tab:** add a trusted contact, toggle consent, delete.
  Phones are shown masked only; the full number is never displayed.
- **Alerts tab:** recent provider failures and 24h counts.
- Reminders tab unchanged apart from the `data.data` fix; CSV
  export now includes cost.
- **Client build fixed:** `npm run build` failed identically on
  the clean `dev` base before this change (a `findLastIndex` lib
  error, default-vs-named imports in `Demo.tsx`, an unused
  variable). Three small fixes in `useHelloHelp.ts` and `Demo.tsx`
  make the build pass; `Admin.tsx` itself has zero `tsc` errors.

### 5. Tests (`f118f17`)

`server/tests/cost.test.ts` (7), `server/tests/alerts.test.ts`
(4), `server/tests/retention.test.ts` (3) — including the plan's
own example (a 5-minute call is ~₹2.45 STT) and the alert buffer
cap (100 events, newest kept).

## 2. How to check it (controlled test)

1. Open `/admin` with the API key: calls show masked phones and
   a cost per call; the total at the top is the sum of the listed
   calls. Filter by safety flag and check the list narrows.
2. Contacts tab: add a contact (consent on) — it appears masked;
   toggle consent off and the contact is no longer usable for
   escalation; delete it and it disappears.
3. Alerts tab: with no failures it says none; after a provider
   failure (e.g. a bad Sarvam key in a test deploy) the failure
   appears here with its call id.
4. Costs are estimates: a 5-minute call with ~650 TTS characters
   should show about ₹4.40 AI cost. Exotel charges are on top
   and are not shown.

## 3. Explicitly deferred

- **Persistent alerting:** email / SMS on repeated failures, and
  cost caps — Phase 7 deploy work. The in-memory alerts here are
  a dashboard view, not a paging system.
- **Live verification:** cost logging needs a real call against
  real providers to confirm the token counts and the STT seconds
  match what Sarvam/Gemini actually bill. The retention job needs
  a live Supabase to confirm the delete runs (migration 004 has
  not been applied to a real database).
- **Phase 6 — test matrix + pilot:** the scripted test calls and
  the 3–5 user pilot, including checking the dashboard with a
  caregiver on real calls.
- **Phase 1 live exit test:** still open — no live phone call has
  been made yet.
