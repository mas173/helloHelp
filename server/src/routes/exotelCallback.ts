import { Router, Request, Response } from 'express';
import { supabase, type Reminder } from '../db/client';
import { advanceReminderTime, handleReminderRetry } from '../reminders/scheduler';
import { escalationFlowHandler, reminderFlowHandler } from '../reminders/outbound';
import logger from '../logger';

const callbackLog = logger.child({ component: 'exotel-callback' });

const router = Router();

// GET /exotel/reminder-flow/:reminderId — XML for reminder playback
router.get('/reminder-flow/:reminderId', reminderFlowHandler);

// GET /exotel/escalation-flow — XML for trusted-contact calls
router.get('/escalation-flow', escalationFlowHandler);

/** Extracts an explicit reminder ID from query string or Exotel CustomField. */
export function extractReminderIdFromCallback(
  queryReminderId: unknown,
  customField: unknown
): string | null {
  if (typeof queryReminderId === 'string' && queryReminderId.trim().length > 0) {
    return queryReminderId.trim();
  }
  if (typeof customField === 'string' && customField.startsWith('reminder:')) {
    const id = customField.slice('reminder:'.length).trim();
    return id || null;
  }
  return null;
}

/**
 * POST /exotel/outbound-callback
 * Exotel sends call status updates here.
 */
export function expandPhoneVariants(phones: string[]): string[] {
  const variants = new Set<string>();
  for (const raw of phones) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    variants.add(trimmed);
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 10) {
      const tail10 = digits.slice(-10);
      variants.add(tail10);
      variants.add(`0${tail10}`);
      variants.add(`+91${tail10}`);
      variants.add(`91${tail10}`);
    }
  }
  return Array.from(variants);
}

router.post('/outbound-callback', async (req: Request, res: Response): Promise<void> => {
  // Always return 200 immediately so Exotel doesn't retry
  res.status(200).json({ ok: true });

  const { CallSid, Status, To, From, Duration, CustomField } = req.body as {
    CallSid?: string;
    Status?: string;
    To?: string;
    From?: string;
    Duration?: string;
    CustomField?: string;
  };

  callbackLog.info(
    {
      CallSid,
      Status,
      To: To ? To.slice(0, 5) + '***' : undefined,
      From: From ? From.slice(0, 5) + '***' : undefined,
      Duration,
      CustomField,
    },
    'Exotel callback received'
  );

  // Ignore escalation-call status callbacks so they never alter reminders
  const escalationId = req.query['escalationId'];
  if (
    (typeof escalationId === 'string' && escalationId.length > 0) ||
    (typeof CustomField === 'string' && CustomField.startsWith('escalation:'))
  ) {
    callbackLog.info({ CallSid, Status }, 'Escalation call status received');
    return;
  }

  if (!Status) {
    callbackLog.warn({ body: req.body }, 'Missing Status in callback — ignoring');
    return;
  }

  try {
    const explicitReminderId = extractReminderIdFromCallback(req.query['reminderId'], CustomField);
    let reminder: Pick<Reminder, 'id' | 'status' | 'attempts' | 'repeat' | 'remind_at_utc'> | null = null;

    if (explicitReminderId) {
      const { data } = await supabase
        .from('reminders')
        .select('id, status, attempts, repeat, remind_at_utc')
        .eq('id', explicitReminderId)
        .single();
      if (data) reminder = data as Pick<Reminder, 'id' | 'status' | 'attempts' | 'repeat' | 'remind_at_utc'>;
    } else {
      const phones = [To, From].filter((p): p is string => typeof p === 'string' && p.length > 0);
      if (phones.length === 0) {
        callbackLog.warn({ body: req.body }, 'Missing To/From and reminderId in callback — ignoring');
        return;
      }
      const phoneVariants = expandPhoneVariants(phones);
      const { data } = await supabase
        .from('reminders')
        .select('id, status, attempts, repeat, remind_at_utc')
        .in('phone_raw', phoneVariants)
        .in('status', ['calling', 'pending'])
        .order('remind_at_utc', { ascending: false })
        .limit(1)
        .single();
      if (data) reminder = data as Pick<Reminder, 'id' | 'status' | 'attempts' | 'repeat' | 'remind_at_utc'>;
    }

    if (!reminder) {
      callbackLog.warn({ explicitReminderId }, 'No matching reminder found for callback');
      return;
    }

    if (Status === 'completed') {
      const nextTime = advanceReminderTime(reminder.remind_at_utc, reminder.repeat);
      if (nextTime) {
        await supabase
          .from('reminders')
          .update({ status: 'pending', attempts: 0, remind_at_utc: nextTime })
          .eq('id', reminder.id);
        callbackLog.info({ reminderId: reminder.id, nextTime, CallSid }, 'Recurring reminder rescheduled');
      } else {
        await supabase.from('reminders').update({ status: 'called' }).eq('id', reminder.id);
        callbackLog.info({ reminderId: reminder.id, CallSid }, 'Reminder marked as called');
      }
    } else if (Status === 'no-answer' || Status === 'failed' || Status === 'busy') {
      await handleReminderRetry(reminder.id);
      callbackLog.info({ reminderId: reminder.id, Status }, 'Reminder retry handled');
    } else {
      callbackLog.debug({ reminderId: reminder.id, Status }, 'No action for status');
    }
  } catch (err) {
    callbackLog.error({ err, CallSid }, 'Error processing Exotel callback');
  }
});

export default router;
