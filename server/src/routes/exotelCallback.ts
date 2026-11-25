import { Router, Request, Response } from 'express';
import { supabase } from '../db/client';
import { handleReminderRetry } from '../reminders/scheduler';
import { escalationFlowHandler, reminderFlowHandler } from '../reminders/outbound';
import logger from '../logger';

const callbackLog = logger.child({ component: 'exotel-callback' });

const router = Router();

// GET /exotel/reminder-flow/:reminderId — TwiML for outbound
// reminder calls. (Previously defined but never mounted, so
// Exotel's fetch of this URL 404'd — fixed in Phase 3.)
router.get('/reminder-flow/:reminderId', reminderFlowHandler);

// GET /exotel/escalation-flow — TwiML for trusted-contact calls.
router.get('/escalation-flow', escalationFlowHandler);

/**
 * POST /exotel/outbound-callback
 * Exotel sends call status updates here.
 * Body: { CallSid, Status, To, From, Duration }
 * Status values: 'completed', 'busy', 'no-answer', 'failed', 'in-progress'
 *
 * Logic:
 * - Find reminder by phone_raw = To field (most recent 'calling' or 'pending')
 * - If status === 'completed': UPDATE status='called'
 * - If status === 'no-answer' | 'failed' | 'busy': call handleReminderRetry(id)
 * - Return 200 OK always
 */
router.post('/outbound-callback', async (req: Request, res: Response): Promise<void> => {
  // Always return 200 immediately so Exotel doesn't retry
  res.status(200).json({ ok: true });

  const { CallSid, Status, To, From, Duration } = req.body as {
    CallSid?: string;
    Status?: string;
    To?: string;
    From?: string;
    Duration?: string;
  };

  callbackLog.info(
    { CallSid, Status, To: To ? To.slice(0, 5) + '***' : undefined, Duration },
    'Exotel callback received'
  );

  if (!To || !Status) {
    callbackLog.warn({ body: req.body }, 'Missing To or Status in callback — ignoring');
    return;
  }

  try {
    // Find the most recent 'calling' or 'pending' reminder for this phone number
    const { data, error } = await supabase
      .from('reminders')
      .select('id, status, attempts')
      .eq('phone_raw', To)
      .in('status', ['calling', 'pending'])
      .order('remind_at_utc', { ascending: false })
      .limit(1)
      .single();

    if (error || !data) {
      callbackLog.warn(
        { To: To.slice(0, 5) + '***', err: error },
        'No matching reminder found for callback'
      );
      return;
    }

    const reminderId: string = data.id;

    if (Status === 'completed') {
      await supabase.from('reminders').update({ status: 'called' }).eq('id', reminderId);
      callbackLog.info({ reminderId, CallSid }, 'Reminder marked as called');
    } else if (Status === 'no-answer' || Status === 'failed' || Status === 'busy') {
      await handleReminderRetry(reminderId);
      callbackLog.info({ reminderId, Status }, 'Reminder retry handled');
    } else {
      // in-progress or other statuses — no action needed
      callbackLog.debug({ reminderId, Status }, 'No action for status');
    }
  } catch (err) {
    callbackLog.error({ err, CallSid }, 'Error processing Exotel callback');
  }
});

export default router;
