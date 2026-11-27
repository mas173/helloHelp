import { Request, Response } from 'express';
import { config } from '../config';
import { supabase, Reminder } from '../db/client';
import type { ContactRow } from '../db/contacts';
import logger from '../logger';

const outboundLog = logger.child({ component: 'exotel-outbound' });

// ─── Outbound Call ────────────────────────────────────────────────────────────

/**
 * Makes an outbound call via Exotel to deliver a reminder.
 */
export async function makeOutboundCall(reminder: Reminder): Promise<void> {
  const url = `https://${config.exotelApiKey}:${config.exotelToken}@${config.exotelSubdomain}/v1/Accounts/${config.exotelSid}/Calls/connect`;

  const params = new URLSearchParams({
    From: config.exotelCallerId,
    To: reminder.phone_raw,
    CallerId: config.exotelCallerId,
    Url: `${config.baseUrl}/exotel/reminder-flow/${reminder.id}`,
    StatusCallback: `${config.baseUrl}/exotel/outbound-callback`,
    StatusCallbackContentType: 'application/json',
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error(`Exotel HTTP ${response.status}: ${response.statusText}`);
    }

    const data = (await response.json()) as any;
    const callSid = data?.Call?.Sid ?? data?.Sid ?? 'unknown';
    outboundLog.info(
      { reminderId: reminder.id, callSid, to: reminder.phone_raw.slice(0, 5) + '***' },
      'Outbound call initiated'
    );
  } catch (err) {
    outboundLog.error(
      { reminderId: reminder.id, err },
      'Failed to initiate outbound call'
    );
    throw err;
  }
}

// ─── Escalation Call ──────────────────────────────────────────────────────────

/**
 * Calls a trusted contact when the elderly caller asked for human
 * help and no Exotel agent transfer was available. The contact
 * hears a generic message (no names, numbers or call details) and
 * is asked to call the caller back. Returns the Exotel call SID.
 * Throws on failure — the caller in voiceHandler falls back to
 * the honest no-contact message.
 */
export async function makeEscalationCall(contact: ContactRow): Promise<string> {
  const url = `https://${config.exotelApiKey}:${config.exotelToken}@${config.exotelSubdomain}/v1/Accounts/${config.exotelSid}/Calls/connect`;

  const params = new URLSearchParams({
    From: config.exotelCallerId,
    To: contact.phone_raw,
    CallerId: config.exotelCallerId,
    Url: `${config.baseUrl}/exotel/escalation-flow`,
    StatusCallback: `${config.baseUrl}/exotel/outbound-callback`,
    StatusCallbackContentType: 'application/json',
  });

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Exotel HTTP ${response.status}: ${response.statusText}`);
  }

  const data = (await response.json()) as { Call?: { Sid?: string }; Sid?: string };
  const callSid = data?.Call?.Sid ?? data?.Sid ?? 'unknown';
  outboundLog.info(
    { contactId: contact.id, callSid },
    'Escalation call to trusted contact initiated'
  );
  return callSid;
}

/**
 * GET /exotel/escalation-flow
 * TwiML for the trusted contact's phone: a generic request to call
 * the elderly caller back. No names, numbers or call details are
 * spoken — the contact already knows who the caller is.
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

/**
 * Returns a reminder message string in Hindi or English.
 */
export function getReminderMessage(task: string, language: string): string {
  if (language === 'en') {
    return `Hello, it's time for your ${task}.`;
  }
  return `Namaste, aapki ${task} ka samay ho gaya hai.`;
}

// ─── Exotel Call Flow Handler ─────────────────────────────────────────────────

/**
 * GET /exotel/reminder-flow/:reminderId
 * Returns TwiML-like XML for Exotel to execute during the outbound call.
 */
export async function reminderFlowHandler(req: Request, res: Response): Promise<void> {
  const { reminderId } = req.params;

  let task = 'dawai'; // default fallback
  let language = 'hi';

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
