import cron from 'node-cron';
import { supabase, Reminder } from '../db/client';
import { makeOutboundCall } from './outbound';
import logger from '../logger';

const schedulerLog = logger.child({ component: 'reminder-scheduler' });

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
          .eq('status', 'pending'); // Only update if still pending

        if (lockError) {
          schedulerLog.warn({ reminderId: reminder.id, err: lockError }, 'Failed to lock reminder — skipping');
          continue;
        }

        // Trigger outbound call
        try {
          await makeOutboundCall(reminder);
        } catch (callErr) {
          schedulerLog.error({ reminderId: reminder.id, err: callErr }, 'Outbound call failed');
        }

        // Update attempts and timestamp regardless of call success/failure
        await supabase
          .from('reminders')
          .update({
            attempts: reminder.attempts + 1,
            last_attempted_at: new Date().toISOString(),
          })
          .eq('id', reminder.id);
      }
    } catch (err) {
      schedulerLog.error({ err }, 'Unexpected error in reminder scheduler');
    }
  });
}

/**
 * Handles retry logic for a reminder when a call was not answered.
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
