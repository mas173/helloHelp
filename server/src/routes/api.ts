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

// PATCH /api/reminders/:id — update task, scheduled time (UTC), or repeat
router.patch('/reminders/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const body = req.body as Record<string, unknown>;
  const updates: Record<string, unknown> = {};

  if (typeof body.task === 'string') {
    const trimmed = body.task.trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Invalid task', message: 'Task cannot be empty' });
      return;
    }
    updates.task = trimmed;
  }

  if (typeof body.remind_at_utc === 'string') {
    const parsed = new Date(body.remind_at_utc);
    if (Number.isNaN(parsed.getTime())) {
      res.status(400).json({ error: 'Invalid time', message: 'remind_at_utc must be a valid ISO timestamp' });
      return;
    }
    updates.remind_at_utc = parsed.toISOString();
    updates.status = 'pending';
    updates.attempts = 0;
  }

  if (typeof body.repeat === 'string') {
    if (!['none', 'daily', 'weekly'].includes(body.repeat)) {
      res.status(400).json({ error: 'Invalid repeat', message: 'repeat must be none, daily, or weekly' });
      return;
    }
    updates.repeat = body.repeat;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: 'No fields to update' });
    return;
  }

  const { data, error } = await supabase
    .from('reminders')
    .update(updates)
    .eq('id', id)
    .select('id, user_id, phone_masked, task, remind_at_utc, repeat, status, attempts, last_attempted_at, created_at')
    .single();

  if (error) {
    logger.error({ err: error, reminderId: id }, 'Failed to update reminder');
    res.status(500).json({ error: 'Database error', message: error.message });
    return;
  }

  res.json({ data, updated: true });
});

// DELETE /api/reminders/:id — remove a reminder
router.delete('/reminders/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { error } = await supabase.from('reminders').delete().eq('id', id);
  if (error) {
    logger.error({ err: error, reminderId: id }, 'Failed to delete reminder');
    res.status(500).json({ error: 'Database error', message: error.message });
    return;
  }
  res.json({ deleted: true, id });
});

// GET /api/calls?limit=50&safety_flag=emergency
router.get('/calls', async (req: Request, res: Response) => {
  const safetyFlag = req.query['safety_flag'] as string | undefined;
  const limit = Math.min(parseInt(req.query['limit'] as string ?? '50', 10), 200);

  let query = supabase
    .from('calls')
    .select('id, user_id, phone_masked, started_at, ended_at, duration_seconds, summary, language, safety_flag, turn_count, transcript_turns, created_at')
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

// DELETE /api/calls/:id — remove a call & its chat transcript
router.delete('/calls/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const { error } = await supabase.from('calls').delete().eq('id', id);
  if (error) {
    logger.error({ err: error, callId: id }, 'Failed to delete call');
    res.status(500).json({ error: 'Database error', message: error.message });
    return;
  }
  res.json({ deleted: true, id });
});

export default router;
