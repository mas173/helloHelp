import { describe, it, expect, vi } from 'vitest';
import WebSocket from 'ws';
import {
  AI_AGENT_PEER_ID,
  getOnlineRtcPeers,
  normalizePeerId,
  routeSignalingMessage,
} from '../src/ws/webrtcSignaling';

describe('normalizePeerId', () => {
  it('normalizes Indian mobile numbers with country code or leading 0 to 10 digits', () => {
    expect(normalizePeerId('+91 98765-43210')).toBe('9876543210');
    expect(normalizePeerId('09876543210')).toBe('9876543210');
    expect(normalizePeerId('9876543210')).toBe('9876543210');
  });

  it('normalizes alphanumeric peer names safely', () => {
    expect(normalizePeerId(' Caregiver-1 ')).toBe('caregiver-1');
    expect(normalizePeerId('')).toBe('');
  });
});

describe('routeSignalingMessage', () => {
  it('forwards valid call_offer to normalized online target peer with sender id', () => {
    const sent: string[] = [];
    const targetWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn((msg: string) => sent.push(msg)),
    } as unknown as WebSocket;

    const result = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'call_offer', to: '+919811122233', sdp: { type: 'offer', sdp: 'v=0...' } }),
      (id) => (id === '9811122233' ? targetWs : undefined)
    );

    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0])).toMatchObject({
      type: 'call_offer',
      from: '9876543210',
      to: '+919811122233',
    });
  });

  it('notifies sender with peer_offline when target is not connected', () => {
    const senderSent: string[] = [];
    const senderWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn((msg: string) => senderSent.push(msg)),
    } as unknown as WebSocket;

    const result = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'call_offer', to: '+919811122233' }),
      (id) => (id === '9876543210' ? senderWs : undefined)
    );

    expect(result).toEqual({ ok: false, error: 'Target peer offline' });
    expect(JSON.parse(senderSent[0])).toMatchObject({
      type: 'peer_offline',
      to: '9811122233',
    });
  });

  it('rejects calling self and unsupported message types', () => {
    expect(
      routeSignalingMessage('9876543210', JSON.stringify({ type: 'call_offer', to: '+919876543210' }))
    ).toEqual({ ok: false, error: 'Cannot call your own peer ID' });

    const targetWs = { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
    expect(
      routeSignalingMessage(
        '9876543210',
        JSON.stringify({ type: 'hack', to: '9811122233' }),
        () => targetWs
      )
    ).toEqual({ ok: false, error: 'Unsupported signaling type: hack' });
  });

  it('keeps permanent AI agent always online and auto-accepts calls to it', () => {
    const peers = getOnlineRtcPeers();
    expect(peers.some((p) => p.peerId === AI_AGENT_PEER_ID && p.isAi === true)).toBe(true);

    const callerSent: string[] = [];
    const callerWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn((msg: string) => callerSent.push(msg)),
    } as unknown as WebSocket;

    const offerRes = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'call_offer', to: AI_AGENT_PEER_ID }),
      (id) => (id === '9876543210' ? callerWs : undefined)
    );
    expect(offerRes.ok).toBe(true);
    expect(JSON.parse(callerSent[0])).toMatchObject({
      type: 'ai_call_accepted',
      from: AI_AGENT_PEER_ID,
      to: '9876543210',
    });

    const hangupRes = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'call_hangup', to: AI_AGENT_PEER_ID }),
      (id) => (id === '9876543210' ? callerWs : undefined)
    );
    expect(hangupRes.ok).toBe(true);
  });

  it('accepts ai_reminder_accept and ai_reminder_reject signaling messages', () => {
    const acceptRes = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'ai_reminder_accept', to: AI_AGENT_PEER_ID, reminderId: 'rem-1' }),
      () => undefined
    );
    expect(acceptRes.ok).toBe(true);

    const rejectRes = routeSignalingMessage(
      '9876543210',
      JSON.stringify({ type: 'ai_reminder_reject', to: AI_AGENT_PEER_ID, reminderId: 'rem-1' }),
      () => undefined
    );
    expect(rejectRes.ok).toBe(true);
  });
});
