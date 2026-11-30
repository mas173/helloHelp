import { Router, Request, Response } from 'express';
import { maskPhone } from '../config';
import { normalizeCallerKey } from '../ws/sessionManager';
import logger from '../logger';

const streamLog = logger.child({ component: 'reminder-stream' });

interface StreamSubscriber {
  res: Response;
  phonesRaw: string[];
  phonesMasked: string[];
  callerKeys: string[];
}

const subscribers = new Set<StreamSubscriber>();

function formatMasked(phoneRaw: string): string {
  const digits = phoneRaw.replace(/\D/g, '');
  if (digits.length >= 6) return maskPhone(phoneRaw);
  return phoneRaw.trim();
}

export interface ReminderAlarmPayload {
  id: string;
  phone_raw: string;
  phone_masked: string;
  task: string;
  remind_at_utc: string;
  repeat: string;
}

function formatUtcAsIst(utcIso: string): string {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return utcIso;
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Pushes a due-reminder alarm event to any disconnected browser tabs
 * listening for this caller's reminders via SSE.
 * Returns the number of browser clients notified.
 */
export function emitReminderAlarm(reminder: ReminderAlarmPayload): number {
  const targetKey = normalizeCallerKey(reminder.phone_raw);
  const timeIst = formatUtcAsIst(reminder.remind_at_utc);
  const payload = JSON.stringify({
    id: reminder.id,
    task: reminder.task,
    timeIst,
    repeat: reminder.repeat,
    message: `Namaste, aapki ${reminder.task} ka samay ho gaya hai.`,
    triggeredAt: new Date().toISOString(),
  });

  let sentCount = 0;
  for (const sub of subscribers) {
    const matches =
      (reminder.phone_raw && sub.phonesRaw.includes(reminder.phone_raw)) ||
      (reminder.phone_masked && sub.phonesMasked.includes(reminder.phone_masked)) ||
      (targetKey && sub.callerKeys.includes(targetKey));

    if (!matches) continue;

    try {
      sub.res.write(`event: reminder_due\ndata: ${payload}\n\n`);
      sentCount++;
    } catch {
      subscribers.delete(sub);
    }
  }

  if (sentCount > 0) {
    streamLog.info({ reminderId: reminder.id, sentCount }, 'Reminder alarm pushed via SSE');
  }
  return sentCount;
}

export function getReminderStreamSubscriberCount(): number {
  return subscribers.size;
}

const router = Router();

/**
 * GET /api/reminders/stream?phone=<callerId>
 * Server-Sent Events stream for browser reminder alarm pop-ups when
 * the user is not currently on an active voice call.
 */
router.get('/', (req: Request, res: Response) => {
  const phonesRaw = String(req.query.phone ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (phonesRaw.length === 0) {
    res.status(400).json({ error: 'phone query parameter is required' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sub: StreamSubscriber = {
    res,
    phonesRaw,
    phonesMasked: phonesRaw.map(formatMasked),
    callerKeys: phonesRaw.map(normalizeCallerKey).filter(Boolean),
  };
  subscribers.add(sub);

  res.write(': connected\n\n');

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      subscribers.delete(sub);
    }
  }, 25_000);
  keepAlive.unref();

  req.on('close', () => {
    clearInterval(keepAlive);
    subscribers.delete(sub);
  });
});

export default router;
