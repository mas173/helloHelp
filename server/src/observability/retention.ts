// 90-day retention for call summaries (Phase 5).
//
// Two steps, run daily:
//  1. After 7 days, clear `transcript_turns` on old calls — the
//     dashboard never shows transcripts, and a full transcript is
//     sensitive data kept unnecessarily. (New rows already store
//     none; this is for rows written before Phase 5.)
//  2. After 90 days, delete the call rows themselves (summary
//     included) — the README's retention promise, now code.
// Reminders, contacts and schemes are not touched: a reminder is
// a future obligation, not a call log, and contacts/schemes are
// configuration, not history.

import cron from 'node-cron';
import { supabase } from '../db/client';
import logger from '../logger';

const retentionLog = logger.child({ component: 'retention' });

export const TRANSCRIPT_RETENTION_DAYS = 7;
export const CALL_RETENTION_DAYS = 90;

/** ISO cutoff: anything started before this is older than `days`. */
export function retentionCutoff(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

export interface RetentionResult {
  transcriptsCleared: number;
  callsDeleted: number;
}

/**
 * One retention pass. Returns how many rows were affected.
 * Never throws — a failure is logged and reported as zero, so a
 * bad database day never crashes the scheduler.
 */
export async function runRetention(now: Date = new Date()): Promise<RetentionResult> {
  const result: RetentionResult = { transcriptsCleared: 0, callsDeleted: 0 };
  try {
    const transcriptCutoff = retentionCutoff(TRANSCRIPT_RETENTION_DAYS, now);
    const cleared = await supabase
      .from('calls')
      .update({ transcript_turns: [] })
      .lt('started_at', transcriptCutoff)
      .select('id');
    if (!cleared.error && cleared.data) result.transcriptsCleared = cleared.data.length;
    if (cleared.error) retentionLog.warn({ err: cleared.error }, 'Failed to clear old transcripts');

    const callCutoff = retentionCutoff(CALL_RETENTION_DAYS, now);
    const deleted = await supabase
      .from('calls')
      .delete()
      .lt('started_at', callCutoff)
      .select('id');
    if (!deleted.error && deleted.data) result.callsDeleted = deleted.data.length;
    if (deleted.error) retentionLog.warn({ err: deleted.error }, 'Failed to delete old calls');
  } catch (err) {
    retentionLog.error({ err }, 'Retention pass failed');
  }
  retentionLog.info(result, 'Retention pass done');
  return result;
}

/** Daily at 03:00 server time. Started from index.ts. */
export function startRetentionJob(): void {
  retentionLog.info('Retention job started (daily 03:00)');
  cron.schedule('0 3 * * *', async () => {
    await runRetention();
  });
}
