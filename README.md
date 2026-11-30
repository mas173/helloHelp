# HelloHelp — Voice-First AI Assistant for Elderly Indians

> **One call. Someone listens. Someone helps.**  
> Dial an ordinary phone number and speak naturally in Hindi, Hinglish, or English — no smartphone, no app, no internet, and no IVR menus.

---

## The Problem

Millions of people in India struggle to get answers to everyday questions because essential information sits behind apps, websites, small text, and English-heavy services:

- *"How do I check my pension status?"*
- *"What is this medicine for?"*
- *"Which scholarship suits my grandchild?"*
- *"What does this bank message mean — is it a scam?"*

Apps assume a smartphone, mobile data, reading comfort, and digital confidence. **Senior citizens are affected most** — especially those living alone in villages or small towns while children work in other cities. Several times a week they face messages they cannot decode, medicine labels they cannot read, welfare schemes they do not know how to apply for, or suspicious calls asking for an OTP or fake KYC update.

## Why Voice Comes First

Speaking is the most natural interface. Everyone already knows how to make a phone call. In HelloHelp, **the phone call is the entire product** — it feels like calling a kind, knowledgeable neighbour, and reminders arrive back as an ordinary phone call rather than an app notification.

### Who Benefits First
1. **Elderly Indians (60+, 150M+ nationwide)** living alone, with low vision, or using basic feature phones.
2. **First-time internet users and regional-language speakers** more comfortable in Hindi or Hinglish than English.
3. **Pilot Rollout Target:** 500 elderly users across two districts in Bihar, scaling to 50,000 users within a year through families, panchayat offices, and local health workers.

---

## How HelloHelp Works

1. **Dial & Greet:** The caller dials the HelloHelp number (or tests via Browser Demo / WebRTC) and hears a warm greeting in simple Hindi.
2. **Ask Naturally:** The caller speaks freely in Hindi, Hinglish, or English — zero keypad menus.
3. **Clear, Patient Reply:** HelloHelp listens patiently, asks to repeat if audio is unclear, and responds in **2–4 short, everyday sentences**.
4. **Set Voice Reminders:** Say what and when (e.g., *"Raat 8 baje dawai yaad dilana"*). HelloHelp reads it back to confirm (`Haan ya na?`).
5. **Automatic Reminder Delivery & Snooze:** At the scheduled time (IST → stored in UTC):
   - If the user is in an **active voice call**, the AI speaks the reminder live.
   - If the user is **online on WebRTC** (even after ending a call), `hellohelp-ai` rings them with an audible ringtone and an **Incoming Call** banner below the navbar on any screen; missed or rejected calls snooze in exact **2-minute** increments (up to 3 attempts).
   - Otherwise, a **Reminder Alarm pop-up** with sound appears via SSE (and Exotel places an outbound PSTN call when configured). Every alarm and AI call is stored chronologically in the **🔔 Notification Bell** in the navbar.

### What HelloHelp Offers
- **Everyday Practical Answers (Google Search Grounded):** Direct spoken answers for weather, trains, farming, civic services, and daily-life questions — never deflecting callers to websites or apps.
- **Education & Scholarships:** School/college questions, exams, scholarships, and skill learning guidance.
- **Health & Medication Guidance:** General information on common medicines, uses, and precautions — always paired with advice to confirm dosage with a doctor or pharmacist.
- **Government Schemes & Pensions:** Verified scheme eligibility, required documents, application steps, and official helplines (e.g., IGNOAPS Old Age Pension, Ayushman Bharat PM-JAY, Elder Line `14567`, SCSS, APY, RVY, NALSA).
- **Banking, UPI & Scam Protection:** Plain-language explanations of bank SMSs, UPI steps, and immediate fraud warnings on fake KYC links or OTP/PIN requests.
- **Safety First:** Immediate `112` emergency alert on medical crisis keywords, plus optional escalation to a consenting trusted family contact.
- **Caregiver Dashboard (`/admin`):** View call summaries and full conversation transcripts, **Edit** reminder tasks/scheduled IST times/repeat schedules, **Delete** call/chat logs or reminders, and manage trusted contacts.

---

## Pilot Success Signals & Risk Mitigation

### Measuring Impact (Pilot Targets)
| Signal | Target | How It Is Tracked |
|---|---|---|
| **Resolution** | >= 80% of calls resolved | End-of-call check & caregiver summary review |
| **Return Use** | >= 60% call again within 30 days | Repeat caller tracking (masked phone + timestamps) |
| **Reminders** | >= 85% reminder calls answered | Outbound call status (`called` / `missed` / retries) |
| **Scam Protection** | High scam-check engagement | Logged `scam_warning` & `otp_warning` safety flags |
| **Speed & Clarity** | First reply < 2s; low failed-STT rate | Provider alerts & turn-level latency monitoring |

### Risk Mitigation
- **Hallucination / Wrong Advice:** Seeded government schemes (`schemes` table + curated fallback) inject verified eligibility, documents, and helplines; medical queries never prescribe dosages and always advise consulting a doctor/pharmacist; reminders always require explicit voice confirmation before saving.
- **Noisy Environments / Regional Accents:** Clarifies up to 2 times before offering human/family escalation instead of guessing; supports Roman-script Hindi/Hinglish/Bhojpuri/Maithili vocabulary cues.
- **Emergency Situations:** Emergency symptoms immediately trigger `"Abhi 112 par call kijiye"` and offer to connect a trusted contact.
- **Telephony & AI Cost Control:** Per-call STT seconds, TTS characters, Gemini tokens, and estimated INR cost are logged in the database for pilot budgeting without cluttering the caregiver UI.

---

## Architecture

```mermaid
flowchart LR
    A["Basic Phone / Mobile"] -->|PSTN| B["Exotel Telephony\n(/bots/hellohelp)"]
    B -->|WebSocket 8kHz PCM| C["HelloHelp Server\n(/ws/voice)"]
    D["Browser Demo (/demo)"] -->|WebSocket 8kHz PCM| C
    E["WebRTC Caller (/webrtc)"] -->|Signaling /ws/rtc\nAI Peer: hellohelp-ai| C

    C --> F["Sarvam AI STT\n(saaras:v4)"]
    F --> G["Safety & Intent Guard\n(112 / OTP / Scam / Reminders)"]
    G --> H["Google Gemini\n(gemini-2.5-flash)"]
    H -->|Verified Schemes & Chat| I[("Supabase\nPostgreSQL")]
    H --> J["Sarvam AI TTS\n(bulbul:v3)"]
    J -->|8kHz Audio| B
    J -->|8kHz Audio| D
    J -->|8kHz Audio| E

    K["Reminder Scheduler\n(node-cron)"] -->|Outbound Call| B
    K -->|Live Ring /ws/rtc| E
    K -->|SSE Alarm /api/reminders/stream| D
    K --> I
    L["Caregiver Dashboard (/admin)"] -->|REST /api/*| I
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** and **npm 9+**
- **Supabase** project (free tier works)
- **API Keys:** [Sarvam AI](https://sarvam.ai), [Google AI Studio (Gemini)](https://aistudio.google.com), and [Exotel](https://my.exotel.com) (optional for local browser demo/WebRTC)

### 1. Install Dependencies
```bash
git clone <repo-url>
cd helloHelp
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Fill in SARVAM_API_KEY, GEMINI_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY, API_KEY, etc.
```

### 3. Database Setup (Supabase SQL Editor or `psql`)
Run the migrations and seed data in order:
1. `server/src/db/migrations/001_init.sql`
2. `server/src/db/migrations/002_contacts.sql`
3. `server/src/db/migrations/003_schemes_seed.sql`
4. `server/src/db/migrations/004_costs.sql`
5. `server/src/db/migrations/005_grants.sql`
6. `server/src/db/seeds/schemes.sql` *(optional extended 15-scheme catalog)*

### 4. Run Development or Production Build
```bash
# Development (starts backend on :3000; run Vite client separately if developing UI)
npm run dev

# Production build (compiles server + builds client into server/dist/public)
npm run build
npm start
```

Open:
- **Voice Demo:** `http://localhost:3000/demo`
- **WebRTC Calling (Always-Online AI Peer `hellohelp-ai` + P2P):** `http://localhost:3000/webrtc`
- **Caregiver Dashboard:** `http://localhost:3000/admin`
- **Health Check:** `http://localhost:3000/health`

---

## Environment Variables

| Variable | Required | Default / Notes |
|---|---|---|
| `PORT` | No | `3000` |
| `API_KEY` | Yes (for `/admin` & `/api/*`) | Admin API key header (`x-api-key`) |
| `SARVAM_API_KEY` | Yes (for voice) | Sarvam AI subscription key (STT & TTS) |
| `SARVAM_STT_MODEL` | No | `saaras:v4` |
| `SARVAM_STT_LANGUAGE` | No | `hi-IN` (supports `'auto'` on `saaras:v4`) |
| `SARVAM_TTS_MODEL` | No | `bulbul:v3` |
| `SARVAM_TTS_SPEAKER` | No | `shubh` (auto-selected by model if blank) |
| `GEMINI_API_KEY` | Yes (for LLM) | Google Gemini API key |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Yes | Supabase `service_role` key (or `SUPABASE_SECRET_KEY`) |
| `EXOTEL_SID`, `EXOTEL_TOKEN`, `EXOTEL_CALLER_ID`, `EXOTEL_APP_ID` | For PSTN | Exotel account credentials & ExoPhone |
| `EXOTEL_SUBDOMAIN` | No | `api.exotel.com` (or `api.in.exotel.com`) |
| `EXOTEL_BOT_ID` | No | `hellohelp` |
| `BASE_URL` | For PSTN webhooks | Public `https://` URL (e.g. Render or ngrok) |

---

## Key Endpoints & Pages

| Path | Type | Auth | Purpose |
|---|---|---|---|
| `/demo` | Page | None | Browser voice demo (microphone -> `/ws/voice`) |
| `/webrtc` | Page | None | WebRTC calling; permanent AI agent `hellohelp-ai` always online + browser-to-browser P2P |
| `/admin` | Page | `API_KEY` in UI | Caregiver dashboard (call summaries, conversation chats, reminders, trusted contacts) |
| `/ws/voice` & `/ws/voice/:token` | WebSocket | Token for Exotel | Bidirectional 8 kHz PCM voice pipeline |
| `/ws/rtc` | WebSocket | None | WebRTC signaling + always-online `hellohelp-ai` peer |
| `/bots/hellohelp/:token` | HTTP GET | None | Exotel Voicebot endpoint returning `wss://` stream URL |
| `/exotel/outbound-callback` | HTTP POST | Exotel | Updates reminder call status (`completed`, retries, recurring schedule) |
| `/exotel/reminder-flow/:reminderId` | HTTP GET | None | ExoML playback for outbound reminder calls |
| `/api/calls`, `/api/reminders`, `/api/contacts` | REST | `x-api-key` | Caregiver dashboard data, edit (`PATCH /api/reminders/:id`), and delete (`DELETE /api/calls/:id`, `/api/reminders/:id`) |
| `/api/reminders/stream` | SSE | None | Real-time browser alarm stream for due reminders when not in an active voice call |
| `/health` | HTTP GET | None | Server uptime and provider configuration status |

---

## Testing

```bash
npm test --prefix server
```

Runs the Vitest suite (`17` test files, `207` tests) covering safety checks, language detection, scheme normalization, Gemini chat history sanitization, intent parsing, reminder IST→UTC conversion & retry scheduling, Exotel protocol/transfer parsing, WebRTC signaling & AI peer/reminder routing, cost calculation, and data retention cutoffs.

---

## Privacy & Data Retention

- **Phone Masking:** Caller phone numbers are stored masked (`987*****10`) in call logs, reminders, and trusted contacts.
- **No Raw Audio Stored:** Audio streams are processed in memory and never persisted to disk or database.
- **Automated Retention (`retention.ts`):** Conversation chat turns (`transcript_turns`) are cleared after **7 days**, and call rows/summaries are deleted after **90 days**.
- **Row-Level Security:** Enabled on all Supabase tables.

## License

MIT
