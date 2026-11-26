import { Router, Request, Response } from 'express';
import { supabase } from '../db/client';
import { getFailureCounts, getRecentAlerts } from '../observability/alerts';
import logger from '../logger';

const router = Router();

// GET /api/alerts — recent provider failures (STT / TTS / LLM …)
// and counts per provider in the last 24h. In-memory only: a
// restart clears the list, and the dashboard says so.
router.get('/alerts', (_req: Request, res: Response) => {
  res.json({
    data: getRecentAlerts(50),
    counts24h: getFailureCounts(24),
    note: 'Alerts are kept in memory and clear on restart.',
  });
});

// GET /api/reminders?status=pending&limit=50
router.get('/reminders', async (req: Request, res: Response) => {
  const status = req.query['status'] as string | undefined;
  const limit = Math.min(parseInt(req.query['limit'] as string ?? '50', 10), 200);

  let query = supabase
    .from('reminders')
    .select('id, user_id, phone_masked, task, remind_at_utc, repeat, status, attempts, last_attempted_at, created_at')
    .order('remind_at_utc', { ascending: true })
    .limit(limit);

  if (status) {
    query = query.eq('status', status);
  }

  const { data, error } = await query;

  if (error) {
    logger.error({ err: error }, 'Failed to query reminders');
    res.status(500).json({ error: 'Database error', message: error.message });
    return;
  }

  res.json({ data, count: data?.length ?? 0 });
});

// GET /api/calls?limit=50&safety_flag=emergency
router.get('/calls', async (req: Request, res: Response) => {
  const safetyFlag = req.query['safety_flag'] as string | undefined;
  const limit = Math.min(parseInt(req.query['limit'] as string ?? '50', 10), 200);

  // Never return raw transcripts (transcript_turns is not selected,
  // and new rows no longer store it — Phase 5).
  let query = supabase
    .from('calls')
    .select('id, user_id, phone_masked, started_at, ended_at, duration_seconds, summary, language, safety_flag, turn_count, stt_seconds, tts_chars, gemini_input_tokens, gemini_output_tokens, cost_inr, created_at')
    .order('started_at', { ascending: false })
    .limit(limit);

  if (safetyFlag) {
    query = query.eq('safety_flag', safetyFlag);
  }

  const { data, error } = await query;

  if (error) {
    logger.error({ err: error }, 'Failed to query calls');
    res.status(500).json({ error: 'Database error', message: error.message });
    return;
  }

  res.json({ data, count: data?.length ?? 0 });
});

export default router;
