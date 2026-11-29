import cron from 'node-cron';
import { config } from '../config';
import { supabase, Reminder } from '../db/client';
import { makeOutboundCall, normalizeExotelPhone } from './outbound';
import { sessionManager } from '../ws/sessionManager';
import logger from '../logger';

const schedulerLog = logger.child({ component: 'reminder-scheduler' });

/**
 * Computes the next UTC occurrence for a repeating reminder, or null for one-shot.
 */
export function advanceReminderTime(
  remindAtUtc: string,
  repeat: Reminder['repeat'],
  nowMs: number = Date.now()
): string | null {
  if (repeat === 'none') return null;
  const stepMs = (repeat === 'weekly' ? 7 : 1) * 24 * 60 * 60 * 1000;
  let nextMs = new Date(remindAtUtc).getTime();
  if (!Number.isFinite(nextMs)) nextMs = nowMs;
  while (nextMs <= nowMs) {
    nextMs += stepMs;
  }
  return new Date(nextMs).toISOString();
}

/**
 * Starts the reminder scheduler.
 * Runs every minute; checks for pending reminders due in the next 30 seconds.
 */
export function startReminderScheduler(): void {
  schedulerLog.info('Reminder scheduler started');

  cron.schedule('* * * * *', async () => {
    try {
      // Fetch pending reminders due now (within the next 30 seconds), with < 3 attempts
      const { data: dueReminders, error } = await supabase
        .from('reminders')
        .select('*')
        .eq('status', 'pending')
        .lt('attempts', 3)
        .lte('remind_at_utc', new Date(Date.now() + 30000).toISOString());

      if (error) {
        schedulerLog.error({ err: error }, 'Failed to fetch due reminders');
        return;
      }

      const reminders = (dueReminders ?? []) as Reminder[];
      schedulerLog.info({ count: reminders.length }, 'Scheduler tick — due reminders');

      for (const reminder of reminders) {
        // Optimistic lock: set status to 'calling' to prevent double-call
        const { error: lockError } = await supabase
          .from('reminders')
          .update({ status: 'calling' })
          .eq('id', reminder.id)
          .eq('status', 'pending');

        if (lockError) {
          schedulerLog.warn({ reminderId: reminder.id, err: lockError }, 'Failed to lock reminder — skipping');
          continue;
        }

        const nextAttempts = reminder.attempts + 1;
        await supabase
          .from('reminders')
          .update({
            attempts: nextAttempts,
            last_attempted_at: new Date().toISOString(),
          })
          .eq('id', reminder.id);

        // If the caller is currently active on /demo or /webrtc and either Exotel
        // is not configured or the caller ID is a non-PSTN WebRTC name, deliver live.
        const activeSession = sessionManager.findActiveByCaller(
          reminder.phone_masked,
          reminder.phone_raw
        );
        const pstnDigits = normalizeExotelPhone(reminder.phone_raw).replace(/\D/g, '');
        const canPlaceExotel = config.providers.exotel && pstnDigits.length >= 10;

        if (activeSession?.deliverReminder && !canPlaceExotel) {
          const delivered = await activeSession.deliverReminder(reminder.task);
          if (delivered) {
            const nextTime = advanceReminderTime(reminder.remind_at_utc, reminder.repeat);
            if (nextTime) {
              await supabase
                .from('reminders')
                .update({ status: 'pending', attempts: 0, remind_at_utc: nextTime })
                .eq('id', reminder.id);
            } else {
              await supabase.from('reminders').update({ status: 'called' }).eq('id', reminder.id);
            }
            schedulerLog.info({ reminderId: reminder.id }, 'Reminder delivered live in active browser session');
            continue;
          }
        }

        // Trigger outbound call; if initiating the call fails immediately,
        // schedule a retry or mark missed instead of stranding in 'calling'.
        try {
          await makeOutboundCall(reminder);
        } catch (callErr) {
          schedulerLog.error({ reminderId: reminder.id, err: callErr }, 'Outbound call failed');
          await handleReminderRetry(reminder.id);
        }
      }
    } catch (err) {
      schedulerLog.error({ err }, 'Unexpected error in reminder scheduler');
    }
  });
}

/**
 * Handles retry logic for a reminder when a call was not answered or failed to initiate.
 * - If attempts < 3: retries in 5 minutes
 * - If attempts >= 3: marks as 'missed'
 */
export async function handleReminderRetry(reminderId: string): Promise<void> {
  const { data, error } = await supabase
    .from('reminders')
    .select('*')
    .eq('id', reminderId)
    .single();

  if (error || !data) {
    schedulerLog.error({ reminderId, err: error }, 'handleReminderRetry: reminder not found');
    return;
  }

  const reminder = data as Reminder;

  if (reminder.attempts < 3) {
    const retryAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    await supabase
      .from('reminders')
      .update({ status: 'pending', remind_at_utc: retryAt })
      .eq('id', reminderId);

    schedulerLog.info(
      { reminderId, attempts: reminder.attempts, retryAt },
      'Scheduled retry in 5 minutes'
    );
  } else {
    await supabase
      .from('reminders')
      .update({ status: 'missed' })
      .eq('id', reminderId);

    schedulerLog.warn(
      { reminderId, attempts: reminder.attempts },
      'Max attempts reached — marked as missed'
    );
  }
}
