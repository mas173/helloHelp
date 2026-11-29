import WebSocket from 'ws';
import { IncomingMessage } from 'http';
import logger from '../logger';
import { maskPhone } from '../config';

const rtcLog = logger.child({ component: 'webrtc-signaling' });

export const AI_AGENT_PEER_ID = 'hellohelp-ai';
export const AI_AGENT_LABEL = 'HelloHelp AI Agent';
const SERVER_STARTED_AT = new Date().toISOString();

export interface RtcPeerInfo {
  peerId: string;
  label: string;
  connectedAt: string;
  isAi?: boolean;
}

interface PeerEntry {
  ws: WebSocket;
  peerId: string;
  connectedAt: string;
}

const AI_RING_TIMEOUT_MS = 35_000;

interface PendingAiRing {
  reminderId: string;
  reminderTask: string;
  peerId: string;
  timer: NodeJS.Timeout;
  onAccepted: () => Promise<void> | void;
  onMissed: () => Promise<void> | void;
}

const peers = new Map<string, PeerEntry>();
const pendingAiRings = new Map<string, PendingAiRing>();

function resolvePendingAiRing(
  peerId: string,
  reminderId?: string
): PendingAiRing | undefined {
  if (reminderId && pendingAiRings.has(reminderId)) {
    const entry = pendingAiRings.get(reminderId);
    if (entry && entry.peerId === peerId) {
      return entry;
    }
  }
  for (const entry of pendingAiRings.values()) {
    if (entry.peerId === peerId) {
      return entry;
    }
  }
  return undefined;
}

/**
 * Rings an online WebRTC browser peer from the permanent AI Calling Agent
 * (`hellohelp-ai`) to deliver a scheduled reminder. Returns true if the peer
 * is online and the incoming call ring was dispatched.
 */
export function sendAiReminderCallOffer(
  phoneRaw: string,
  reminder: { id: string; task: string },
  callbacks: {
    onAccepted: () => Promise<void> | void;
    onMissed: () => Promise<void> | void;
  }
): boolean {
  const peerId = normalizePeerId(phoneRaw);
  if (!peerId) return false;
  const peer = peers.get(peerId);
  if (!peer || peer.ws.readyState !== WebSocket.OPEN) {
    return false;
  }

  // Clear any stale ring for the same reminderId
  const existing = pendingAiRings.get(reminder.id);
  if (existing) {
    clearTimeout(existing.timer);
    pendingAiRings.delete(reminder.id);
  }

  const timer = setTimeout(() => {
    const current = pendingAiRings.get(reminder.id);
    if (!current) return;
    pendingAiRings.delete(reminder.id);
    const targetPeer = peers.get(current.peerId);
    if (targetPeer && targetPeer.ws.readyState === WebSocket.OPEN) {
      sendJson(targetPeer.ws, {
        type: 'call_hangup',
        from: AI_AGENT_PEER_ID,
        reminderId: reminder.id,
        reason: 'missed',
      });
    }
    Promise.resolve(current.onMissed()).catch((err) =>
      rtcLog.error({ err, reminderId: reminder.id }, 'AI reminder onMissed callback failed')
    );
  }, AI_RING_TIMEOUT_MS);
  timer.unref();

  pendingAiRings.set(reminder.id, {
    reminderId: reminder.id,
    reminderTask: reminder.task,
    peerId,
    timer,
    onAccepted: callbacks.onAccepted,
    onMissed: callbacks.onMissed,
  });

  sendJson(peer.ws, {
    type: 'incoming_call',
    from: AI_AGENT_PEER_ID,
    callerName: 'HelloHelp AI Reminder',
    isAi: true,
    reminderId: reminder.id,
    reminderTask: reminder.task,
  });
  return true;
}

/**
 * Normalises a phone number or peer identifier for WebRTC signaling.
 * Indian numbers with +91 / 0 prefixes resolve to their 10-digit tail so
 * "+919876543210", "09876543210", and "9876543210" reach the same peer.
 */
export function normalizePeerId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 13 && /^[\d+\s()-]+$/.test(trimmed)) {
    return digits.slice(-10);
  }
  return trimmed.toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export function getOnlineRtcPeers(): RtcPeerInfo[] {
  const aiAgent: RtcPeerInfo = {
    peerId: AI_AGENT_PEER_ID,
    label: AI_AGENT_LABEL,
    connectedAt: SERVER_STARTED_AT,
    isAi: true,
  };
  const humanPeers = Array.from(peers.values()).map((entry) => ({
    peerId: entry.peerId,
    label: /^\d{10,}$/.test(entry.peerId) ? maskPhone(entry.peerId) : entry.peerId,
    connectedAt: entry.connectedAt,
  }));
  return [aiAgent, ...humanPeers];
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastPeerList(): void {
  const list = getOnlineRtcPeers();
  for (const entry of peers.values()) {
    sendJson(entry.ws, { type: 'peers', peers: list });
  }
}

/**
 * Pure message router for unit testing and connection handling.
 */
export function routeSignalingMessage(
  fromPeerId: string,
  rawText: string,
  lookupPeer: (id: string) => WebSocket | undefined = (id) => peers.get(id)?.ws
): { ok: boolean; error?: string } {
  let msg: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: 'Malformed signaling payload' };
    }
    msg = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }

  const type = typeof msg.type === 'string' ? msg.type : '';
  const toRaw = typeof msg.to === 'string' ? msg.to : '';
  const toPeerId = normalizePeerId(toRaw);

  if (!type || !toPeerId) {
    return { ok: false, error: 'type and target peer "to" are required' };
  }

  if (toPeerId === fromPeerId) {
    return { ok: false, error: 'Cannot call your own peer ID' };
  }

  const allowedTypes = new Set([
    'call_offer',
    'call_answer',
    'ice_candidate',
    'call_reject',
    'call_hangup',
    'ai_reminder_accept',
    'ai_reminder_reject',
  ]);
  if (!allowedTypes.has(type)) {
    return { ok: false, error: `Unsupported signaling type: ${type}` };
  }

  // Always-online AI Calling Agent: handle signaling directly without
  // requiring a separate browser tab to be logged in as hellohelp-ai.
  if (toPeerId === AI_AGENT_PEER_ID) {
    const senderWs = lookupPeer(fromPeerId);
    const reminderId = typeof msg.reminderId === 'string' ? msg.reminderId : undefined;

    if (type === 'ai_reminder_accept') {
      const pending = resolvePendingAiRing(fromPeerId, reminderId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingAiRings.delete(pending.reminderId);
        if (senderWs && senderWs.readyState === WebSocket.OPEN) {
          sendJson(senderWs, {
            type: 'ai_call_accepted',
            from: AI_AGENT_PEER_ID,
            to: fromPeerId,
            label: AI_AGENT_LABEL,
            reminderId: pending.reminderId,
            reminderTask: pending.reminderTask,
          });
        }
        Promise.resolve(pending.onAccepted()).catch((err) =>
          rtcLog.error({ err, reminderId: pending.reminderId }, 'AI reminder onAccepted callback failed')
        );
      }
      return { ok: true };
    }

    if (type === 'ai_reminder_reject' || type === 'call_reject') {
      const pending = resolvePendingAiRing(fromPeerId, reminderId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingAiRings.delete(pending.reminderId);
        Promise.resolve(pending.onMissed()).catch((err) =>
          rtcLog.error({ err, reminderId: pending.reminderId }, 'AI reminder onMissed callback failed')
        );
      }
      return { ok: true };
    }

    if (type === 'call_offer' && senderWs && senderWs.readyState === WebSocket.OPEN) {
      sendJson(senderWs, {
        type: 'ai_call_accepted',
        from: AI_AGENT_PEER_ID,
        to: fromPeerId,
        label: AI_AGENT_LABEL,
      });
    }
    return { ok: true };
  }

  const targetWs = lookupPeer(toPeerId);
  if (!targetWs || targetWs.readyState !== WebSocket.OPEN) {
    const senderWs = lookupPeer(fromPeerId);
    if (senderWs) {
      sendJson(senderWs, {
        type: 'peer_offline',
        to: toPeerId,
        message: `Peer "${toRaw || toPeerId}" is not online on WebRTC right now.`,
      });
    }
    return { ok: false, error: 'Target peer offline' };
  }

  sendJson(targetWs, {
    ...msg,
    from: fromPeerId,
  });

  return { ok: true };
}

export function handleRtcSignalingConnection(ws: WebSocket, req: IncomingMessage): void {
  const url = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);
  const rawPeerId = url.searchParams.get('peerId') ?? '';
  const peerId = normalizePeerId(rawPeerId);

  if (!peerId) {
    sendJson(ws, { type: 'error', message: 'Valid peerId (phone number or name) is required' });
    ws.close(1008, 'Missing peerId');
    return;
  }

  if (peerId === AI_AGENT_PEER_ID) {
    sendJson(ws, {
      type: 'error',
      message: `"${AI_AGENT_PEER_ID}" is reserved for the HelloHelp AI Calling Agent.`,
    });
    ws.close(1008, 'Reserved peerId');
    return;
  }

  const existing = peers.get(peerId);
  if (existing && existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
    sendJson(existing.ws, {
      type: 'error',
      message: 'Another tab connected with this same peer ID.',
    });
    existing.ws.close(1000, 'Replaced by newer connection');
  }

  peers.set(peerId, {
    ws,
    peerId,
    connectedAt: new Date().toISOString(),
  });

  rtcLog.info({ peerId: /^\d{10,}$/.test(peerId) ? maskPhone(peerId) : peerId }, 'WebRTC peer registered');
  sendJson(ws, { type: 'registered', peerId });
  broadcastPeerList();

  ws.on('message', (data) => {
    const text = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
    const result = routeSignalingMessage(peerId, text);
    if (!result.ok && result.error !== 'Target peer offline') {
      sendJson(ws, { type: 'error', message: result.error });
    }
  });

  const cleanup = () => {
    const current = peers.get(peerId);
    if (current && current.ws === ws) {
      peers.delete(peerId);
      for (const [remId, pending] of pendingAiRings.entries()) {
        if (pending.peerId === peerId) {
          clearTimeout(pending.timer);
          pendingAiRings.delete(remId);
          Promise.resolve(pending.onMissed()).catch((err) =>
            rtcLog.error({ err, reminderId: remId }, 'AI reminder onMissed on disconnect failed')
          );
        }
      }
      broadcastPeerList();
    }
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);
}
