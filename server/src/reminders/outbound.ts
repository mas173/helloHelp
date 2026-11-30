import { Request, Response } from 'express';
import { config, maskPhone } from '../config';
import { supabase, Reminder } from '../db/client';
import type { ContactRow } from '../db/contacts';
import { recordFailure } from '../observability/alerts';
import logger from '../logger';

const outboundLog = logger.child({ component: 'exotel-outbound' });

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Normalises a phone number for Exotel (keeps leading + and digits). */
export function normalizeExotelPhone(raw: string): string {
  return raw.trim().replace(/[^\d+]/g, '');
}

/** True when `url` is a public http/https URL reachable by Exotel webhooks. */
export function isPublicCallbackUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '0.0.0.0' && host !== '::1';
  } catch {
    return false;
  }
}

/**
 * Builds the Exotel Flow (ExoML) URL used by `/Calls/connect.json`.
 * Uses EXOTEL_FLOW_URL if explicitly set; otherwise derives the standard
 * Exotel app URL from EXOTEL_SID, EXOTEL_APP_ID, and cluster region.
 */
export function buildExotelFlowUrl(
  sid: string,
  appId: string,
  subdomain: string,
  overrideUrl = ''
): string {
  if (overrideUrl.trim()) return overrideUrl.trim();
  const myHost = subdomain.toLowerCase().includes('.in.') ? 'my.in.exotel.com' : 'my.exotel.com';
  return `http://${myHost}/${sid}/exoml/start_voice/${appId}`;
}

export interface ExotelConnectParamsInput {
  toPhone: string;
  callerId: string;
  flowUrl: string;
  customField?: string;
  statusCallbackUrl?: string;
}

/**
 * Builds URL-encoded parameters for Exotel v1 `POST /Calls/connect.json`.
 * In Exotel's flow-connect mode, `From` is the recipient phone dialed first
 * and `Url` is the Exotel dashboard flow (`exoml/start_voice/<app_id>`).
 */
export function buildExotelConnectParams(input: ExotelConnectParamsInput): URLSearchParams {
  const params = new URLSearchParams({
    From: normalizeExotelPhone(input.toPhone),
    CallerId: input.callerId,
    Url: input.flowUrl,
    CallType: 'trans',
  });
  if (input.customField) {
    params.set('CustomField', input.customField.slice(0, 200));
  }
  if (input.statusCallbackUrl && isPublicCallbackUrl(input.statusCallbackUrl)) {
    params.set('StatusCallback', input.statusCallbackUrl);
    params.set('StatusCallbackContentType', 'application/json');
  }
  return params;
}

export interface OutboundCallResult {
  callSid: string;
  status: string;
}

/**
 * Shared Exotel v1 outbound call initiator (`/Calls/connect.json`).
 * Surfaces Exotel's `RestException.Message` on non-2xx responses and records
 * a provider alert when a call fails.
 */
export async function placeExotelCall(options: {
  toPhone: string;
  customField?: string;
  statusCallbackPath?: string;
}): Promise<OutboundCallResult> {
  if (!config.providers.exotel) {
    throw new Error(
      'Exotel is not configured. Set EXOTEL_SID, EXOTEL_TOKEN, EXOTEL_CALLER_ID, and EXOTEL_APP_ID.'
    );
  }

  const recipient = normalizeExotelPhone(options.toPhone);
  if (recipient.replace(/\D/g, '').length < 10) {
    throw new Error(`Invalid destination phone number: ${maskPhone(options.toPhone)}`);
  }

  const url = `https://${config.exotelSubdomain}/v1/Accounts/${config.exotelSid}/Calls/connect.json`;
  const basicAuth = Buffer.from(`${config.exotelApiKey}:${config.exotelToken}`).toString('base64');
  const flowUrl = buildExotelFlowUrl(
    config.exotelSid,
    config.exotelAppId,
    config.exotelSubdomain,
    config.exotelFlowUrl
  );

  const callbackUrl =
    config.baseUrl && options.statusCallbackPath
      ? `${config.baseUrl}${options.statusCallbackPath}`
      : undefined;

  if (options.statusCallbackPath && (!callbackUrl || !isPublicCallbackUrl(callbackUrl))) {
    outboundLog.warn(
      { baseUrl: config.baseUrl || '(unset)' },
      'BASE_URL is unset or localhost — omitting StatusCallback for Exotel outbound call'
    );
  }

  const params = buildExotelConnectParams({
    toPhone: recipient,
    callerId: config.exotelCallerId,
    flowUrl,
    customField: options.customField,
    statusCallbackUrl: callbackUrl,
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basicAuth}`,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const rawBody = await response.text().catch(() => '');

    if (!response.ok) {
      let detail = response.statusText;
      try {
        const errJson = JSON.parse(rawBody) as { RestException?: { Message?: string } };
        if (errJson.RestException?.Message) {
          detail = errJson.RestException.Message;
        } else if (rawBody) {
          detail = rawBody.slice(0, 200);
        }
      } catch {
        if (rawBody) detail = rawBody.slice(0, 200);
      }
      throw new Error(`Exotel HTTP ${response.status}: ${detail}`);
    }

    const data = (rawBody ? JSON.parse(rawBody) : {}) as {
      Call?: { Sid?: string; Status?: string };
      Sid?: string;
      Status?: string;
    };
    const callSid = data?.Call?.Sid ?? data?.Sid ?? 'unknown';
    const status = data?.Call?.Status ?? data?.Status ?? 'queued';
    outboundLog.info(
      { callSid, status, to: maskPhone(recipient), customField: options.customField },
      'Exotel outbound call initiated'
    );
    return { callSid, status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Exotel outbound call failed';
    recordFailure('outbound', options.customField ?? 'outbound', msg);
    outboundLog.error(
      { err, to: maskPhone(recipient), customField: options.customField },
      'Failed to initiate Exotel outbound call'
    );
    throw err;
  }
}

// ─── Outbound Call ────────────────────────────────────────────────────────────

/** Makes an outbound call via Exotel to deliver a scheduled reminder. */
export async function makeOutboundCall(reminder: Reminder): Promise<OutboundCallResult> {
  return placeExotelCall({
    toPhone: reminder.phone_raw,
    customField: `reminder:${reminder.id}`,
    statusCallbackPath: `/exotel/outbound-callback?reminderId=${encodeURIComponent(reminder.id)}`,
  });
}

// ─── Escalation Call ──────────────────────────────────────────────────────────

/**
 * Calls a trusted contact when the elderly caller asked for human
 * help and no Exotel agent transfer was available. Returns the Exotel call SID.
 */
export async function makeEscalationCall(contact: ContactRow): Promise<string> {
  const result = await placeExotelCall({
    toPhone: contact.phone_raw,
    customField: `escalation:${contact.id}`,
    statusCallbackPath: `/exotel/outbound-callback?escalationId=${encodeURIComponent(contact.id)}`,
  });
  return result.callSid;
}

/**
 * GET /exotel/escalation-flow
 * TwiML/ExoML helper for trusted-contact calls if a flow fetches it.
 */
export function escalationFlowHandler(_req: Request, res: Response): void {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Namaste, HelloHelp se call hai. Aapke parivar wale ko madad chahiye. Kripya unhe turant call kijiye. Dhanyavaad.</Say>
</Response>`;
  res.setHeader('Content-Type', 'application/xml');
  res.status(200).send(xml);
}

// ─── Reminder Message ─────────────────────────────────────────────────────────

/** Returns a reminder message string in Hindi or English. */
export function getReminderMessage(task: string, language: string): string {
  if (language === 'en') {
    return `Hello, it's time for your ${task}.`;
  }
  return `Namaste, aapki ${task} ka samay ho gaya hai.`;
}

// ─── Exotel Call Flow Handler ─────────────────────────────────────────────────

/**
 * GET /exotel/reminder-flow/:reminderId
 * Returns XML for reminder playback if an Exotel Passthru/flow queries it.
 */
export async function reminderFlowHandler(req: Request, res: Response): Promise<void> {
  const { reminderId } = req.params;

  let task = 'dawai'; // default fallback
  const language = 'hi';

  try {
    const { data } = await supabase
      .from('reminders')
      .select('task')
      .eq('id', reminderId)
      .single();

    if (data?.task) {
      task = data.task;
    }
  } catch (err) {
    outboundLog.warn({ reminderId, err }, 'Could not fetch reminder task for call flow');
  }

  const message = getReminderMessage(task, language);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(message)} HelloHelp ki taraf se aapko yaad dilaya ja raha hai.</Say>
  <Pause length="1"/>
  <Say>Dhanyavaad.</Say>
</Response>`;

  res.setHeader('Content-Type', 'application/xml');
  res.status(200).send(xml);
}

// ─── XML escaping helper ──────────────────────────────────────────────────────

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
