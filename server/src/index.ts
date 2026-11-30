import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import express from 'express';
import cors from 'cors';

import { config } from './config';
import logger from './logger';
import { createRateLimiter } from './middleware/rateLimiter';
import { apiKeyMiddleware } from './middleware/apiKey';
import healthRouter from './routes/health';
import apiRouter from './routes/api';
import voiceRouter from './routes/voice';
import contactsRouter from './routes/contacts';
import reminderStreamRouter from './routes/reminderStream';
import exotelRouter from './routes/exotelCallback';
import exotelBotRouter from './routes/exotelBot';
import { handleVoiceConnection } from './ws/voiceHandler';
import { handleRtcSignalingConnection } from './ws/webrtcSignaling';
import { startReminderScheduler } from './reminders/scheduler';
import { startRetentionJob } from './observability/retention';

// ─── App Setup ────────────────────────────────────────────────────────────────

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTTP rate limiter for all routes
app.use(createRateLimiter());

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/health', healthRouter);
app.use('/api/reminders/stream', reminderStreamRouter);
app.use('/api', apiKeyMiddleware, apiRouter);
app.use('/api', apiKeyMiddleware, voiceRouter);
app.use('/api', apiKeyMiddleware, contactsRouter);
app.use('/exotel', exotelRouter);
// Exotel bot endpoint: GET /bots/hellohelp/<token> — no API key, Exotel
// calls it directly. It replies with the wss:// URL for this call.
app.use('/bots', exotelBotRouter);

// ─── Frontend ───────────────────────────────────────────────────────────────
// The built React app lives in dist/public (the client build writes
// there; see client/vite.config.ts). Serve it from the same port so
// opening the app shows the demo, not a JSON 404. In development
// the client runs on its own Vite server and this directory does
// not exist — then these mounts are skipped and API behaviour is
// unchanged.
const publicDirCandidates = [
  path.join(__dirname, 'public'), // production: dist/index.js → dist/public
  path.join(__dirname, '..', 'dist', 'public'), // dev via tsx: src/ → dist/public
];
const publicDir = publicDirCandidates.find((dir) =>
  fs.existsSync(path.join(dir, 'index.html'))
);

if (publicDir) {
  app.use(express.static(publicDir));
  // SPA fallback for the React Router pages (/demo, /admin). API,
  // health, Exotel and bot paths keep their JSON 404 below.
  app.get('*', (req, res, next) => {
    if (/^\/(api|health|exotel|bots|ws)/.test(req.path)) return next();
    if (req.accepts('html')) {
      res.sendFile(path.join(publicDir, 'index.html'));
      return;
    }
    next();
  });
}

// 404 fallback
app.use((_req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// ─── HTTP + WebSocket Server ──────────────────────────────────────────────────

const server = http.createServer(app);

// WebSocket server on /ws/voice and /ws/voice/<token> (Exotel).
// No `path` filter here: the token lives in the path, so the
// connection handler checks the pathname itself.
const wss = new WebSocketServer({ server });

wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  const pathname = new URL(req.url ?? '/', `http://${req.headers.host}`).pathname;
  if (pathname === '/ws/rtc') {
    handleRtcSignalingConnection(ws, req);
    return;
  }
  if (pathname !== '/ws/voice' && !pathname.startsWith('/ws/voice/')) {
    ws.close(1008, 'Unknown WebSocket path');
    return;
  }
  handleVoiceConnection(ws, req);
});

// WebSocket heartbeat — ping every 30s, close if pong not received
const HEARTBEAT_INTERVAL = 30_000;

interface HeartbeatWS extends WebSocket {
  isAlive?: boolean;
}

const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    const hws = ws as HeartbeatWS;
    if (hws.isAlive === false) {
      hws.terminate();
      return;
    }
    hws.isAlive = false;
    hws.ping();
  });
}, HEARTBEAT_INTERVAL);

wss.on('connection', (ws) => {
  const hws = ws as HeartbeatWS;
  hws.isAlive = true;
  hws.on('pong', () => { hws.isAlive = true; });
});

wss.on('close', () => {
  clearInterval(heartbeat);
});

// ─── Startup ──────────────────────────────────────────────────────────────────

server.listen(config.port, () => {
  logger.info(
    {
      version: '1.0.0',
      port: config.port,
      env: config.nodeEnv,
    },
    `🚀 HelloHelp server running on port ${config.port} [${config.nodeEnv}]`
  );

  // Tell the operator what is missing instead of failing: with
  // no keys the app still starts and serves the demo, and anything
  // that needs a provider fails at call time.
  const missing = Object.entries(config.providers)
    .filter(([, ok]) => !ok)
    .map(([name]) => name);
  if (missing.length > 0) {
    logger.warn(
      { missing },
      'Starting without provider keys — voice calls, reminders and the dashboard database will not work until they are set (see .env.example)'
    );
  }

  // Background jobs, skipped in tests (a test run must not fire
  // real reminder calls or delete real call rows).
  // NOTE (Phase 5 fix): startReminderScheduler was defined but
  // never called, so due reminders never fired an outbound call.
  if (config.nodeEnv !== 'test') {
    startReminderScheduler();
    startRetentionJob();
  }
});

// ─── Graceful Shutdown ────────────────────────────────────────────────────────

function shutdown(signal: string) {
  logger.info({ signal }, 'Received shutdown signal — closing connections');

  clearInterval(heartbeat);

  // Close all WebSocket connections
  wss.clients.forEach((ws) => {
    ws.close(1001, 'Server shutting down');
  });

  wss.close(() => {
    logger.info('WebSocket server closed');

    server.close(() => {
      logger.info('HTTP server closed — exiting');
      process.exit(0);
    });
  });

  // Force exit after 10s if connections hang
  setTimeout(() => {
    logger.warn('Forced exit after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
