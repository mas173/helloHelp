// Exotel transfer to an agent, and session_end (Phase 3).
//
// Exotel docs ("Third Party Voicebot Integration", ECC 6X):
// - Step 1 (at call start): POST {} to start.custom_parameters
//   .call_setup_url. The reply holds, under
//   response.data.webhook_config, pre_agent_transfer and
//   session_end, each with its own URL and bearer token. Keep
//   them until the call ends; tokens are valid for 6 hours.
// - Step 2 (when the caller needs a person): POST your JSON to
//   the pre_agent_transfer URL, Authorization: Bearer <token>.
//   The body is any JSON agreed with Exotel; intent is the
//   common routing field. 2xx = accepted — keep the WebSocket
//   open and wait for stop. 401/403 = bad token, 500 "Duplicate
//   Request" = a transfer is already under way (do not retry),
//   500 "voicebot inactive" = do not retry, timeout = retry once.
// - Ending: after the stream ends, POST to the session_end URL
//   with its bearer token and body { call_sid, status:
//   "Completed" }. Best-effort — a failure here must never
//   fail the call or delay hanging up.
//
// Tokens are never logged. All network calls here are best-effort
// wrappers: they return a result, they never throw.

export interface CallSetupConfig {
  transferUrl: string | null;
  transferToken: string | null;
  sessionEndUrl: string | null;
  sessionEndToken: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function extractEndpoint(value: unknown): { url: string | null; token: string | null } {
  const rec = asRecord(value);
  if (!rec) return { url: null, token: null };
  const url = typeof rec.url === 'string' ? rec.url : null;
  const auth = asRecord(rec.auth);
  const cfg = auth ? asRecord(auth.config) : null;
  const token = cfg && typeof cfg.token === 'string' ? cfg.token : null;
  return { url, token };
}

/** Parse a call_setup_url reply into the endpoints Phase 3 needs. */
export function parseCallSetupResponse(data: unknown): CallSetupConfig {
  const empty: CallSetupConfig = {
    transferUrl: null,
    transferToken: null,
    sessionEndUrl: null,
    sessionEndToken: null,
  };
  const root = asRecord(data);
  const response = root ? asRecord(root.response) : null;
  const inner = response ? asRecord(response.data) : null;
  const webhook = inner ? asRecord(inner.webhook_config) : null;
  if (!webhook) return empty;
  const transfer = extractEndpoint(webhook.pre_agent_transfer);
  const sessionEnd = extractEndpoint(webhook.session_end);
  return {
    transferUrl: transfer.url,
    transferToken: transfer.token,
    sessionEndUrl: sessionEnd.url,
    sessionEndToken: sessionEnd.token,
  };
}

// ─── Transfer payload ─────────────────────────────────────────────────────────

export type TransferIntent = 'emergency' | 'human-help' | 'trusted-contact';

export interface TransferPayload {
  intent: TransferIntent;
  language: string;
  summary: string;
  verified: boolean;
  contact_name?: string;
}

/**
 * Build the transfer JSON. Summary is the caller's own words,
 * truncated — never a phone number, OTP, or anything the caller
 * did not say. verified is always false: HelloHelp never verifies
 * identity.
 */
export function buildTransferPayload(
  intent: TransferIntent,
  language: string,
  summary: string,
  contactName?: string
): TransferPayload {
  const payload: TransferPayload = {
    intent,
    language,
    summary: summary.trim().slice(0, 200),
    verified: false,
  };
  if (contactName) payload.contact_name = contactName;
  return payload;
}

// ─── Transfer request ─────────────────────────────────────────────────────────

export type TransferResult =
  | { ok: true; duplicate?: boolean }
  | { ok: false; reason: 'unauthorized' | 'inactive' | 'failed' | 'timeout' };

type FetchFn = typeof fetch;

async function postOnce(
  url: string,
  token: string,
  body: unknown,
  fetchFn: FetchFn
): Promise<{ status: number; text: string }> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  return { status: res.status, text: await res.text().catch(() => '') };
}

function interpretTransferResponse(status: number, text: string): TransferResult {
  if (status >= 200 && status < 300) return { ok: true };
  if (status === 401 || status === 403) return { ok: false, reason: 'unauthorized' };
  if (status === 500 && /duplicate request/i.test(text)) return { ok: true, duplicate: true };
  if (status === 500 && /voicebot inactive/i.test(text)) return { ok: false, reason: 'inactive' };
  return { ok: false, reason: 'failed' };
}

/**
 * Request a transfer to an agent. Retries once on timeout only,
 * per Exotel docs ("Duplicate Request" on the retry means the
 * first one worked). Never throws.
 */
export async function requestTransfer(
  url: string,
  token: string,
  payload: TransferPayload,
  fetchFn: FetchFn = fetch
): Promise<TransferResult> {
  try {
    const first = await postOnce(url, token, payload, fetchFn);
    return interpretTransferResponse(first.status, first.text);
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || /abort/i.test(err.message));
    if (!isTimeout) return { ok: false, reason: 'failed' };
    try {
      const retry = await postOnce(url, token, payload, fetchFn);
      return interpretTransferResponse(retry.status, retry.text);
    } catch {
      return { ok: false, reason: 'timeout' };
    }
  }
}

// ─── Session end ──────────────────────────────────────────────────────────────

/**
 * Best-effort session_end POST after the stream ends. Returns
 * false on any failure; never throws, never delays the caller.
 */
export async function sendSessionEnd(
  url: string,
  token: string,
  callSid: string,
  fetchFn: FetchFn = fetch
): Promise<boolean> {
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ call_sid: callSid, status: 'Completed' }),
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
