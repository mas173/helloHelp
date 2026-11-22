# HelloHelp 🎙️ — AI Voice Assistant for Elderly Indians

## What is HelloHelp?

HelloHelp is a voice-only AI assistant designed specifically for elderly Indians who may not be comfortable with smartphones or apps. Users simply dial a phone number and speak naturally in Hindi, English, or Hinglish — HelloHelp answers questions about government welfare schemes, sets medicine reminders, and provides safety alerts, all without requiring any app installation or internet access. The assistant is powered by Sarvam AI for speech recognition and synthesis, Google Gemini for understanding, and Exotel for telephony.

## Architecture

```mermaid
flowchart LR
    A["📞 Phone Call"] -->|PSTN| B["Exotel\n(Telephony)"]
    B -->|WebSocket\n8kHz PCM| C["HelloHelp Server\n/ws/voice"]
    C --> D["Voice Pipeline"]
    D --> E["STT\nSarvam Saaras"]
    E --> F["Safety Guard\n(Emergency/OTP/Scam)"]
    F --> G["LLM\nGemini Flash"]
    G -->|Scheme Query| H[("Supabase\nDB")]
    G --> I["TTS\nSarvam Bulbul"]
    I -->|8kHz Audio| B

    J["🌐 Browser /demo"] -->|WebSocket| C

    K["⏰ Reminder\nScheduler\n(node-cron)"] -->|Outbound Call API| B
    K --> H
```

## Quick Start (Local Development)

### Prerequisites

- Node.js 20+
- npm 9+
- Supabase account (free tier works)
- API keys: Sarvam AI, Google Gemini, Exotel

### 1. Clone & Install

```bash
git clone <repo>
cd helloHelp
cp .env.example .env
# Edit .env with your keys
npm install
```

### 2. Database Setup

```bash
# Run in Supabase SQL editor or via psql:
psql $SUPABASE_URL < server/src/db/migrations/001_init.sql
psql $SUPABASE_URL < server/src/db/seeds/schemes.sql
```

### 3. Start Development Server

```bash
npm run dev
# Server: http://localhost:3000
# Demo:   http://localhost:3000/demo
# Health: http://localhost:3000/health
```

### 4. Build & Run Production

```bash
npm run build
npm start
```

## Exotel Configuration

### Setting Up Inbound Voice Bot

1. Log in to your Exotel account at [dashboard.exotel.in](https://dashboard.exotel.in)
2. Go to **Apps** → **Create New App**
3. Choose **Voice Bot (WebSocket Streaming)**
4. Set the WebSocket URL to: `wss://your-app.onrender.com/ws/voice`
5. Set audio format: **8kHz, 16-bit PCM Mono**
6. Assign the app to your virtual number (ExoPhone)
7. Set `EXOTEL_SID`, `EXOTEL_TOKEN`, `EXOTEL_CALLER_ID` in `.env`

### Outbound Reminder Calls

Exotel will POST to `POST /exotel/outbound-callback` on call status changes.  
Make sure your `BASE_URL` in `.env` is publicly accessible (use ngrok for local testing):

```bash
ngrok http 3000
# Set BASE_URL=https://xxxx.ngrok.io in .env
```

## Deployment to Render

1. Push to GitHub
2. Connect repo to Render
3. Use `render.yaml` for auto-configuration
4. Set all environment variables in Render dashboard
5. Deploy!

> **Note:** Render free tier has sleep on inactivity — upgrade to Starter (\$7/month) for always-on.

## Deployment to Railway

```bash
npm i -g @railway/cli
railway login
railway init
railway up
# Set env vars in Railway dashboard
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `SARVAM_API_KEY` | Yes | From [sarvam.ai](https://sarvam.ai) dashboard |
| `GEMINI_API_KEY` | Yes | From [aistudio.google.com](https://aistudio.google.com) |
| `EXOTEL_SID` | Yes | Exotel Account SID |
| `EXOTEL_TOKEN` | Yes | Exotel API Token |
| `EXOTEL_SUBDOMAIN` | Yes | e.g. `api.exotel.com` |
| `EXOTEL_CALLER_ID` | Yes | Your Exotel virtual number |
| `EXOTEL_APP_ID` | Yes | Exotel app ID for outbound |
| `SUPABASE_URL` | Yes | From Supabase project settings |
| `SUPABASE_SERVICE_KEY` | Yes | Service role key (not anon!) |
| `BASE_URL` | Yes | Your public URL for callbacks |
| `API_KEY` | Yes | Admin API key for `/api/*` routes |

## API Endpoints

| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| `/health` | GET | None | Health check |
| `/ws/voice` | WS | None | Exotel voice stream |
| `/demo` | GET | None | Browser demo page |
| `/exotel/outbound-callback` | POST | Exotel | Reminder call status |
| `/exotel/reminder-flow/:id` | GET | None | TwiML for outbound |
| `/api/reminders` | GET | API Key | List reminders |
| `/api/calls` | GET | API Key | List calls |
| `/admin` | GET | None | Admin UI (API key in browser) |

## Voice Flow

```
Caller dials → Exotel picks up → WebSocket to /ws/voice
  │
  ├─ Greeting: "Namaste! Main HelloHelp hoon..."
  │
  ├─ [Loop]
  │    ├─ Listen (1.5s silence = end of utterance)
  │    ├─ Safety Check (emergency/OTP/scam/medicine)
  │    ├─ STT: Sarvam Saaras (Hindi/Hinglish/English)
  │    ├─ Scheme search (Supabase, never model memory)
  │    ├─ LLM: Gemini Flash (3 sentences, caller's language)
  │    └─ TTS: Sarvam Bulbul (8kHz, sentence-by-sentence)
  │
  └─ "Bas/Bye/Band karo" → Goodbye → End call
```

## Safety Features

- 🚨 **Emergency**: Detects chest pain, breathing issues, falls → "Abhi 112 par call kijiye"
- 🔒 **OTP Protection**: Any OTP/PIN/Aadhaar mention → immediate warning
- 🛡️ **Scam Detection**: KYC fraud, fake prizes, link traps → warning
- 💊 **Medicine Safety**: Dosage questions → always refer to doctor
- 📋 **Scheme Facts Only**: Government scheme answers from DB only, never hallucinated

## Reminders

Callers can say: *"Raat 8 baje dawai yaad dilana"*

HelloHelp will:
1. Extract task + time using Gemini function calling
2. Read back and confirm: *"8 baje dawai? Haan ya na boliye"*
3. On "haan": save to DB (UTC), confirm
4. At the scheduled time: Exotel calls the number
5. If no answer: retry at +5 min, +10 min, then mark missed

## Running Tests

```bash
cd server
npx vitest run
```

Tests cover:
- IST ↔ UTC conversion
- Reminder parsing (affirmative/negative detection)
- Safety keyword detection (all categories)
- Low-confidence transcript handling

## Privacy & Data

- Phone numbers stored **masked** (e.g., `+91-98***45`)
- Raw audio **never stored** — only text summaries
- Call summaries deleted after 90 days (configure via Supabase retention)
- Row-Level Security enabled on all tables

## License

MIT
