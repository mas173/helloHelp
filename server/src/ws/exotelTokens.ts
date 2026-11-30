// Short-lived per-call tokens for the Exotel bot endpoint.
//
// Flow (Exotel docs, Phase 1): ECC calls GET /bots/hellohelp/<token>,
// the bot endpoint registers that token (or generates one when the
// path has no token) and replies with a wss:// URL carrying the token
// in its path. Exotel then opens the WebSocket to that URL. The voice
// handler consumes the token on connect — one token, one call — and
// rejects WebSocket connections without a registered token.
//
// Tokens are in-memory only, expire after 10 minutes, and are never
// logged. This is not a replacement for the Exotel transfer token
// (issued per call by call_setup_url, Phase 3).

import crypto from 'crypto';

const TOKEN_TTL_MS = 10 * 60 * 1000;

interface TokenEntry {
  expiresAt: number;
}

const tokens = new Map<string, TokenEntry>();

export function createExotelToken(): string {
  // Hex is letters and digits only, as Exotel requires for URL paths.
  const token = crypto.randomBytes(12).toString('hex');
  tokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS });
  return token;
}

export function registerExotelToken(token: string): void {
  tokens.set(token, { expiresAt: Date.now() + TOKEN_TTL_MS });
}

/** Consume a token: true only on the first use, before expiry. */
export function consumeExotelToken(token: string): boolean {
  const entry = tokens.get(token);
  if (!entry) return false;
  tokens.delete(token);
  return Date.now() <= entry.expiresAt;
}

/** Test helper: clear all stored tokens. */
export function clearExotelTokensForTest(): void {
  tokens.clear();
}
