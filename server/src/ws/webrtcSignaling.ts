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

const peers = new Map<string, PeerEntry>();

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
  ]);
  if (!allowedTypes.has(type)) {
    return { ok: false, error: `Unsupported signaling type: ${type}` };
  }

  // Always-online AI Calling Agent: handle signaling directly without
  // requiring a separate browser tab to be logged in as hellohelp-ai.
  if (toPeerId === AI_AGENT_PEER_ID) {
    const senderWs = lookupPeer(fromPeerId);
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
      broadcastPeerList();
    }
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);
}
