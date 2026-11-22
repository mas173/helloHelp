import 'dotenv/config';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import express from 'express';
import cors from 'cors';

import { config } from './config';
import logger from './logger';
import { createRateLimiter } from './middleware/rateLimiter';
import { apiKeyMiddleware } from './middleware/apiKey';
import healthRouter from './routes/health';
import apiRouter from './routes/api';
import exotelRouter from './routes/exotelCallback';

// ─── App Setup ────────────────────────────────────────────────────────────────

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// HTTP rate limiter for all routes
app.use(createRateLimiter());

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/health', healthRouter);
app.use('/api', apiKeyMiddleware, apiRouter);
app.use('/exotel', exotelRouter);

// 404 fallback
app.use((_req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// ─── HTTP + WebSocket Server ──────────────────────────────────────────────────

const server = http.createServer(app);

// WebSocket server on /ws/voice
const wss = new WebSocketServer({ server, path: '/ws/voice' });

// Import voiceHandler lazily (Phase 2 will fill this in)
let voiceHandler: ((ws: WebSocket, req: http.IncomingMessage) => void) | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  voiceHandler = require('./ws/voiceHandler').default;
} catch {
  logger.warn('ws/voiceHandler not found — WebSocket voice sessions will be rejected until Phase 2');
}

wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
  if (voiceHandler) {
    voiceHandler(ws, req);
  } else {
    ws.close(1011, 'Voice handler not yet implemented');
  }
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
