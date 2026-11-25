// Exotel Voicebot (ECC 6X) protocol helpers — Phase 1.
//
// Source: Exotel "Third Party Voicebot Integration"
// (https://docs.exotel.com/harmony/third-party-voicebot-integration,
// updated 19 Nov 2026, read 25 Nov 2026).
//
// - ECC calls the bot's HTTPS endpoint first:
//   GET https://<host>/bots/<bot-id>/<path>
//   bot-id and path are letters and digits only. Reply HTTP 200 with
//   { "url": "wss://<host>/<path>" }. Put any per-call token in the
//   path of the wss:// URL, not in a query string.
// - Each call is one WebSocket carrying JSON text messages both ways.
// - Audio is 16-bit linear PCM, mono, little-endian, base64 in the
//   payload field. Sample rate 8000 Hz by default (16000 / 24000
//   possible, confirmed in start.media_format.sample_rate).
// - Audio the bot sends: chunks of 3.2 KB to 100 KB of raw audio
//   (before base64), each a multiple of 320 bytes.
// - Messages Exotel sends: connected, start, media, dtmf, mark, stop.
// - Messages the bot sends: media, mark, clear.
//
// This module is pure (no network, no session state) so it can be
// unit-tested without a live Exotel call. The WebSocket handler in
// voiceHandler.ts owns the session / VAD / TTS loop; it only uses
// these helpers to translate between Exotel JSON and raw PCM.

export const EXOTEL_MIN_CHUNK_BYTES = 3200;
export const EXOTEL_MAX_CHUNK_BYTES = 100000;
export const EXOTEL_CHUNK_UNIT_BYTES = 320;
export const EXOTEL_DEFAULT_SAMPLE_RATE = 8000;

const ALPHANUMERIC_RE = /^[A-Za-z0-9]+$/;

export function isAlphanumericToken(value: string): boolean {
  return value.length >= 1 && value.length <= 64 && ALPHANUMERIC_RE.test(value);
}

/** Build the wss:// URL returned by the bot endpoint. */
export function buildBotWsUrl(baseUrl: string, token: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  const wsBase = trimmed.replace(/^http:\/\//, 'ws://').replace(/^https:\/\//, 'wss://');
  return `${wsBase}/ws/voice/${token}`;
}

// ─── Inbound messages (Exotel → bot) ─────────────────────────────────────────

export type ExotelInbound =
  | { event: 'connected'; streamSid?: string }
  | {
      event: 'start';
      streamSid: string;
      callSid?: string;
      legSid?: string;
      accountSid?: string;
      from?: string;
      to?: string;
      callSetupUrl?: string;
      sampleRate: number;
    }
  | { event: 'media'; streamSid: string; payload: Buffer; chunk?: string; timestamp?: string }
  | { event: 'dtmf'; streamSid: string; digit: string; duration?: string }
  | { event: 'mark'; streamSid: string; name?: string }
  | { event: 'stop'; streamSid: string; callSid?: string; reason?: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function decodeBase64Pcm(payload: string): Buffer | null {
  if (typeof payload !== 'string' || payload.length === 0) return null;
  // Strict base64: only the base64 alphabet, optional padding.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  try {
    const buf = Buffer.from(payload, 'base64');
    if (buf.length === 0 || buf.length % 2 !== 0) return null;
    return buf;
  } catch {
    return null;
  }
}

/**
 * Parse one Exotel JSON text message. Returns null for anything that
 * is not a well-formed Exotel message (bad JSON, unknown event,
 * missing stream_sid where required, bad base64 audio). Callers must
 * ignore nulls — never crash the call on a malformed frame.
 */
export function parseExotelMessage(text: string): ExotelInbound | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const msg = asRecord(parsed);
  if (!msg) return null;
  const event = asString(msg.event);
  if (!event) return null;

  if (event === 'connected') {
    return { event: 'connected', streamSid: asString(msg.stream_sid) };
  }

  const streamSid = asString(msg.stream_sid);
  if (!streamSid) return null;

  if (event === 'start') {
    const start = asRecord(msg.start);
    if (!start) return null;
    const mediaFormat = asRecord(start.media_format);
    const sampleRateRaw = mediaFormat ? asString(mediaFormat.sample_rate) : undefined;
    const sampleRate = sampleRateRaw ? parseInt(sampleRateRaw, 10) : EXOTEL_DEFAULT_SAMPLE_RATE;
    const customParams = asRecord(start.custom_parameters);
    return {
      event: 'start',
      streamSid,
      callSid: asString(start.call_sid),
      legSid: asString(start.leg_sid),
      accountSid: asString(start.account_sid),
      from: asString(start.from),
      to: asString(start.to),
      callSetupUrl: customParams ? asString(customParams.call_setup_url) : undefined,
      sampleRate: Number.isFinite(sampleRate) ? sampleRate : EXOTEL_DEFAULT_SAMPLE_RATE,
    };
  }

  if (event === 'media') {
    const media = asRecord(msg.media);
    if (!media) return null;
    const payload = decodeBase64Pcm(asString(media.payload) ?? '');
    if (!payload) return null;
    return {
      event: 'media',
      streamSid,
      payload,
      chunk: asString(media.chunk),
      timestamp: asString(media.timestamp),
    };
  }

  if (event === 'dtmf') {
    const dtmf = asRecord(msg.dtmf);
    if (!dtmf) return null;
    const digit = asString(dtmf.digit);
    if (!digit) return null;
    return { event: 'dtmf', streamSid, digit, duration: asString(dtmf.duration) };
  }

  if (event === 'mark') {
    const mark = asRecord(msg.mark);
    return { event: 'mark', streamSid, name: mark ? asString(mark.name) : undefined };
  }

  if (event === 'stop') {
    const stop = asRecord(msg.stop);
    return {
      event: 'stop',
      streamSid,
      callSid: stop ? asString(stop.call_sid) : undefined,
      reason: stop ? asString(stop.reason) : undefined,
    };
  }

  return null;
}

// ─── Outbound messages (bot → Exotel) ────────────────────────────────────────

export function buildMediaMessage(streamSid: string, pcm: Buffer): string {
  return JSON.stringify({
    event: 'media',
    stream_sid: streamSid,
    media: { payload: pcm.toString('base64') },
  });
}

export function buildMarkMessage(streamSid: string, name: string): string {
  return JSON.stringify({ event: 'mark', stream_sid: streamSid, mark: { name } });
}

export function buildClearMessage(streamSid: string): string {
  return JSON.stringify({ event: 'clear', stream_sid: streamSid });
}

/**
 * Split raw PCM into Exotel-compliant chunks: each 3.2 KB, except the
 * last, which is padded with silence (zero bytes) up to a multiple of
 * 320 bytes, with a minimum of 320 bytes. Empty input returns [].
 * Never returns a chunk outside 320–100000 bytes or not a multiple
 * of 320 bytes.
 */
export function chunkPcmForExotel(pcm: Buffer): Buffer[] {
  if (pcm.length === 0) return [];
  const chunks: Buffer[] = [];
  let offset = 0;
  while (offset + EXOTEL_MIN_CHUNK_BYTES <= pcm.length) {
    chunks.push(pcm.subarray(offset, offset + EXOTEL_MIN_CHUNK_BYTES));
    offset += EXOTEL_MIN_CHUNK_BYTES;
  }
  const remainder = pcm.length - offset;
  if (remainder > 0) {
    const paddedLen =
      Math.max(EXOTEL_CHUNK_UNIT_BYTES, Math.ceil(remainder / EXOTEL_CHUNK_UNIT_BYTES) * EXOTEL_CHUNK_UNIT_BYTES);
    const padded = Buffer.alloc(paddedLen);
    pcm.copy(padded, 0, offset, pcm.length);
    chunks.push(padded);
  }
  return chunks;
}
