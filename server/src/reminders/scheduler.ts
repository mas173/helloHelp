import cron from 'node-cron';
import { config } from '../config';
import { supabase, Reminder } from '../db/client';
import { makeOutboundCall, normalizeExotelPhone } from './outbound';
import { sessionManager } from '../ws/sessionManager';
import { emitReminderAlarm } from '../routes/reminderStream';
import { sendAiReminderCallOffer } from '../ws/webrtcSignaling';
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

async function markReminderDelivered(reminder: Reminder): Promise<void> {
  const nextTime = advanceReminderTime(reminder.remind_at_utc, reminder.repeat);
  if (nextTime) {
    await supabase
      .from('reminders')
      .update({ status: 'pending', attempts: 0, remind_at_utc: nextTime })
      .eq('id', reminder.id);
  } else {
    await supabase.from('reminders').update({ status: 'called' }).eq('id', reminder.id);
  }
}

/**
 * Starts the reminder scheduler.
 * Runs every minute; checks for pending reminders due in the next 30 seconds.
 */
export function startReminderScheduler(): void {
  schedulerLog.info('Reminder scheduler started');

  // Recover any reminders left in 'calling' from a previous server run.
  void supabase
    .from('reminders')
    .update({ status: 'pending' })
    .eq('status', 'calling')
    .then(({ error }) => {
      if (error) {
        schedulerLog.warn({ err: error }, 'Failed to recover stale calling reminders on startup');
      }
    });

  cron.schedule('* * * * *', async () => {
    try {
      // Unstick any reminder left in 'calling' for > 3 minutes (e.g. missed Exotel callback).
      const staleCutoff = new Date(Date.now() - 3 * 60 * 1000).toISOString();
      await supabase
        .from('reminders')
        .update({ status: 'pending' })
        .eq('status', 'calling')
        .lt('last_attempted_at', staleCutoff);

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

        // 1. Always speak the reminder live if the user is currently connected
        // in an active voice session (/demo or /webrtc).
        const activeSession = sessionManager.findActiveByCaller(
          reminder.phone_masked,
          reminder.phone_raw
        );
        if (activeSession?.deliverReminder) {
          const delivered = await activeSession.deliverReminder(reminder.task);
          if (delivered) {
            await markReminderDelivered(reminder);
            schedulerLog.info({ reminderId: reminder.id }, 'Reminder delivered live in active voice session');
            continue;
          }
        }

        // 2. User is online on WebRTC (even after ending a previous call) — ring them
        // from hellohelp-ai. If missed or rejected, snooze for 2 minutes.
        const rtcRinging = sendAiReminderCallOffer(
          reminder.phone_raw,
          { id: reminder.id, task: reminder.task },
          {
            onAccepted: async () => {
              await markReminderDelivered(reminder);
              schedulerLog.info({ reminderId: reminder.id }, 'WebRTC AI reminder call accepted');
            },
            onMissed: async () => {
              schedulerLog.info({ reminderId: reminder.id }, 'WebRTC AI reminder call missed/rejected — snoozing 2 minutes');
              await handleReminderRetry(reminder.id);
            },
          }
        );
        if (rtcRinging) {
          schedulerLog.info({ reminderId: reminder.id }, 'Ringing online WebRTC peer for reminder');
          continue;
        }

        // 3. User is not connected on a voice call or WebRTC — show pop-up alarm via SSE
        // if they have the app open in a browser.
        const alarmSentCount = emitReminderAlarm(reminder);
        const pstnDigits = normalizeExotelPhone(reminder.phone_raw).replace(/\D/g, '');
        const canPlaceExotel = config.providers.exotel && pstnDigits.length >= 10;

        if (alarmSentCount > 0) {
          if (canPlaceExotel) {
            try {
              await makeOutboundCall(reminder);
              continue;
            } catch (callErr) {
              schedulerLog.warn(
                { reminderId: reminder.id, err: callErr },
                'Exotel outbound call failed after browser alarm; marking delivered without snoozing'
              );
            }
          }
          await markReminderDelivered(reminder);
          schedulerLog.info({ reminderId: reminder.id, alarmSentCount }, 'Reminder delivered as browser alarm');
          continue;
        }

        // 3. No active voice session and no open browser SSE tab.
        if (canPlaceExotel) {
          try {
            await makeOutboundCall(reminder);
          } catch (callErr) {
            schedulerLog.error({ reminderId: reminder.id, err: callErr }, 'Outbound call failed');
            await handleReminderRetry(reminder.id);
          }
        } else {
          // Never snooze remind_at_utc when Exotel is not configured; preserve the
          // original scheduled time and mark missed.
          await supabase
            .from('reminders')
            .update({ status: 'missed' })
            .eq('id', reminder.id);
          schedulerLog.warn(
            { reminderId: reminder.id },
            'No active session or browser tab and Exotel not configured — marked missed without snoozing'
          );
        }
      }
    } catch (err) {
      schedulerLog.error({ err }, 'Unexpected error in reminder scheduler');
    }
  });
}

/**
 * Handles retry logic for a reminder when a call was not answered or failed to initiate.
 * - If attempts < 3: snoozes/retries in 2 minutes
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
    // Advance from the reminder's scheduled time in exact 2-minute steps so
    // ring timeout (35s) does not drift the snoozed time to an odd minute.
    const stepMs = 2 * 60 * 1000;
    const nowMs = Date.now();
    let nextMs = new Date(reminder.remind_at_utc).getTime();
    if (!Number.isFinite(nextMs)) nextMs = nowMs;
    while (nextMs <= nowMs) {
      nextMs += stepMs;
    }
    const retryAt = new Date(nextMs).toISOString();
    await supabase
      .from('reminders')
      .update({ status: 'pending', remind_at_utc: retryAt })
      .eq('id', reminderId);

    schedulerLog.info(
      { reminderId, attempts: reminder.attempts, retryAt },
      'Snoozed missed reminder for 2 minutes'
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
