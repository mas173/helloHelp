import { describe, it, expect } from 'vitest'
import {
  extractCancelTarget,
  formatIstTime,
  formatReminderList,
  interpretCancelSelection,
  istHourOf,
  matchRemindersForCancel,
} from '../src/reminders/manage'
import { isCancelReminderRequest, isListRemindersRequest } from '../src/ws/intents'
import type { Reminder } from '../src/db/client'

function reminder(id: string, task: string, utcIso: string): Reminder {
  return {
    id,
    user_id: null,
    phone_masked: '987*****10',
    phone_raw: '9876543210',
    task,
    remind_at_utc: utcIso,
    repeat: 'none',
    status: 'pending',
    attempts: 0,
    last_attempted_at: null,
    created_at: '2026-11-26T00:00:00Z',
  }
}

// 20:00 IST = 14:30 UTC; 09:00 IST = 03:30 UTC; 14:00 IST = 08:30 UTC
const dawai = reminder('r1', 'dawai lena', '2026-11-26T14:30:00Z')
const paani = reminder('r2', 'paani peena', '2026-11-26T03:30:00Z')
const dawaiDopahar = reminder('r3', 'dawai lena', '2026-11-26T08:30:00Z')

describe('formatIstTime / istHourOf', () => {
  it('converts 14:30 UTC to 8:00 PM IST', () => {
    expect(formatIstTime('2026-11-26T14:30:00Z')).toBe('8:00 PM')
    expect(istHourOf('2026-11-26T14:30:00Z')).toBe(20)
  })
  it('converts 03:30 UTC to 9:00 AM IST', () => {
    expect(formatIstTime('2026-11-26T03:30:00Z')).toBe('9:00 AM')
    expect(istHourOf('2026-11-26T03:30:00Z')).toBe(9)
  })
  it('handles midnight IST', () => {
    expect(formatIstTime('2026-11-25T18:30:00Z')).toBe('12:00 AM')
  })
})

describe('formatReminderList', () => {
  it('reads reminders back in Hindi with IST times', () => {
    const msg = formatReminderList([dawai, paani], 'hi')
    expect(msg).toContain('2 reminder')
    expect(msg).toContain('dawai lena')
    expect(msg).toContain('8:00 PM')
    expect(msg).toContain('paani peena')
    expect(msg).toContain('9:00 AM')
  })
  it('reads reminders back in English', () => {
    const msg = formatReminderList([dawai], 'en')
    expect(msg).toContain('1 reminder')
    expect(msg).toContain('dawai lena')
    expect(msg).toContain('8:00 PM')
  })
  it('says honestly when there are none', () => {
    expect(formatReminderList([], 'hi')).toContain('koi reminder nahi')
    expect(formatReminderList([], 'en')).toContain('no pending reminders')
  })
  it('mentions daily repetition', () => {
    const daily = { ...dawai, repeat: 'daily' as const }
    expect(formatReminderList([daily], 'hi')).toContain('roz')
  })
  it('caps the read-aloud list at 5 and notes the rest', () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      reminder(`r${i}`, `kaam ${i}`, '2026-11-26T14:30:00Z')
    )
    const msg = formatReminderList(many, 'hi')
    expect(msg).toContain('7 reminder')
    expect(msg).toContain('2 aur')
  })
})

describe('extractCancelTarget', () => {
  it('extracts task words and no time', () => {
    const t = extractCancelTarget('dawai wali yaad cancel karo')
    expect(t.hour24).toBeNull()
    expect(t.taskWords).toContain('dawai')
  })
  it('extracts raat 8 baje as 20:00', () => {
    const t = extractCancelTarget('raat 8 baje wali reminder hatao')
    expect(t.hour24).toBe(20)
  })
  it('extracts subah 9 baje as 09:00', () => {
    const t = extractCancelTarget('subah 9 baje wali yaad cancel karo')
    expect(t.hour24).toBe(9)
  })
  it('extracts a 12-hour clock time', () => {
    const t = extractCancelTarget('8:30 wali reminder cancel karo')
    expect(t.hour24).toBe(8)
  })
})

describe('matchRemindersForCancel', () => {
  it('matches by task text only', () => {
    const m = matchRemindersForCancel([dawai, paani], 'dawai wali yaad cancel karo')
    expect(m.map((r) => r.id)).toEqual(['r1'])
  })
  it('matches by time only', () => {
    const m = matchRemindersForCancel([dawai, paani], 'raat 8 baje wali reminder hatao')
    expect(m.map((r) => r.id)).toEqual(['r1'])
  })
  it('matches by time and task together', () => {
    const m = matchRemindersForCancel(
      [dawai, paani, dawaiDopahar],
      'raat 8 baje dawai wali yaad cancel karo'
    )
    expect(m.map((r) => r.id)).toEqual(['r1'])
  })
  it('returns several matches when the request is vague', () => {
    const m = matchRemindersForCancel([dawai, paani, dawaiDopahar], 'dawai wali yaad cancel karo')
    expect(m.map((r) => r.id)).toEqual(['r1', 'r3'])
  })
  it('returns no match when nothing fits', () => {
    const m = matchRemindersForCancel([dawai, paani], 'subah 6 baje walk wali yaad cancel karo')
    expect(m).toEqual([])
  })
  it('returns no match for a bare cancel with no target', () => {
    expect(matchRemindersForCancel([dawai], 'cancel karo')).toEqual([])
  })
})

describe('interpretCancelSelection', () => {
  it('picks by number words', () => {
    expect(interpretCancelSelection('pehli wali', [dawai, dawaiDopahar])).toBe(0)
    expect(interpretCancelSelection('dusri wali', [dawai, dawaiDopahar])).toBe(1)
    expect(interpretCancelSelection('2', [dawai, dawaiDopahar])).toBe(1)
  })
  it('picks by task words when only one matches', () => {
    expect(interpretCancelSelection('paani wali', [dawai, paani])).toBe(1)
  })
  it('is unclear when the answer names nothing', () => {
    expect(interpretCancelSelection('pata nahi', [dawai, dawaiDopahar])).toBeNull()
    expect(interpretCancelSelection('dawai wali', [dawai, dawaiDopahar])).toBeNull()
  })
})

describe('list / cancel intent detection', () => {
  it('detects list requests', () => {
    expect(isListRemindersRequest('meri yaadein batao')).toBe(true)
    expect(isListRemindersRequest('reminders kya hain')).toBe(true)
    expect(isListRemindersRequest('mere reminders dikhao')).toBe(true)
  })
  it('does not treat a create request as a list request', () => {
    expect(isListRemindersRequest('raat 8 baje dawai yaad dilana')).toBe(false)
  })
  it('detects cancel requests', () => {
    expect(isCancelReminderRequest('dawai wali yaad cancel karo')).toBe(true)
    expect(isCancelReminderRequest('raat 8 baje wali reminder hatao')).toBe(true)
    expect(isCancelReminderRequest('reminder cancel karo')).toBe(true)
  })
  it('does not fire on ordinary chat', () => {
    expect(isCancelReminderRequest('mujhe pension chahiye')).toBe(false)
    expect(isListRemindersRequest('aaj mausam kaisa hai')).toBe(false)
  })
})
