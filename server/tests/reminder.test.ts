import { describe, it, expect } from 'vitest'
import {
  istToUtc,
  isAffirmative,
  isNegative,
  confirmReminder,
  formatReminderConfirmation,
  formatTimeForSpeech,
  parseReminderFromText,
} from '../src/reminders/parser'

describe('IST to UTC conversion', () => {
  it('converts 8:00 PM IST to 14:30 UTC', () => {
    // 20:00 IST = 20:00 - 5:30 = 14:30 UTC
    const result = istToUtc('20:00')
    expect(result.getUTCHours()).toBe(14)
    expect(result.getUTCMinutes()).toBe(30)
  })
  it('converts midnight IST to previous day 18:30 UTC', () => {
    const result = istToUtc('00:00')
    expect(result.getUTCHours()).toBe(18)
    expect(result.getUTCMinutes()).toBe(30)
  })
  it('handles 12h format - 9:30 AM', () => {
    const result = istToUtc('9:30 AM')
    expect(result.getUTCHours()).toBe(4)
    expect(result.getUTCMinutes()).toBe(0)
  })
  it('converts 8:00 PM IST to 14:30 UTC (voice handler path)', () => {
    // The voice handler stores istToUtc(timeIst).toISOString() in
    // remind_at_utc; 20:00 IST = 14:30 UTC the same day.
    const result = istToUtc('8:00 PM')
    expect(result.getUTCHours()).toBe(14)
    expect(result.getUTCMinutes()).toBe(30)
  })
  it('rejects an invalid time format instead of storing it', () => {
    expect(() => istToUtc('not a time')).toThrow()
    expect(() => istToUtc('')).toThrow()
  })
})

describe('Affirmative detection', () => {
  it('detects haan', () => expect(isAffirmative('haan')).toBe(true))
  it('detects ji haan', () => expect(isAffirmative('ji haan')).toBe(true))
  it('detects yes', () => expect(isAffirmative('yes please')).toBe(true))
  it('rejects nahi', () => expect(isAffirmative('nahi')).toBe(false))
})

describe('Negative detection', () => {
  it('detects nahi', () => expect(isNegative('nahi karo')).toBe(true))
  it('detects no', () => expect(isNegative('no')).toBe(true))
})

describe('Reminder confirmation', () => {
  it('confirms on haan / yes', () => {
    expect(confirmReminder('haan')).toBe('confirm')
    expect(confirmReminder('ji haan')).toBe('confirm')
    expect(confirmReminder('yes please')).toBe('confirm')
  })
  it('rejects on nahi / no', () => {
    expect(confirmReminder('nahi')).toBe('reject')
    expect(confirmReminder('no')).toBe('reject')
    expect(confirmReminder('mat karo')).toBe('reject')
  })
  it('is unclear on anything that is not a yes or a no', () => {
    expect(confirmReminder('mujhe pension chahiye')).toBe('unclear')
    expect(confirmReminder('')).toBe('unclear')
  })
})

describe('Reminder confirmation message', () => {
  it('reads the task and time back in Hindi', () => {
    const msg = formatReminderConfirmation('dawai', '8:00 PM', 'none', 'hi')
    expect(msg).toContain('dawai')
    expect(msg).toContain('8:00 PM')
    expect(msg).toContain('Haan ya na boliye')
  })
  it('reads the task and time back in English', () => {
    const msg = formatReminderConfirmation('medicine', '8:00 PM', 'none', 'en')
    expect(msg).toContain('medicine')
    expect(msg).toContain('8:00 PM')
    expect(msg).toContain('yes or no')
  })
  it('mentions daily repetition', () => {
    expect(formatReminderConfirmation('dawai', '8:00 PM', 'daily', 'hi')).toContain('roz')
    expect(formatReminderConfirmation('medicine', '8:00 PM', 'daily', 'en')).toContain('every day')
  })
  it('formats 24h times into 12h AM/PM speech', () => {
    expect(formatTimeForSpeech('20:00')).toBe('8:00 PM')
    expect(formatReminderConfirmation('dawai', '20:00', 'none', 'hi')).toContain('8:00 PM')
  })
})

describe('Devanagari & punctuation confirmation + time normalization', () => {
  it('accepts Devanagari and punctuated affirmatives and negatives', () => {
    expect(confirmReminder('हाँ।')).toBe('confirm')
    expect(confirmReminder('जी हाँ, कर दीजिए!')).toBe('confirm')
    expect(confirmReminder('Haan.')).toBe('confirm')
    expect(confirmReminder('नहीं।')).toBe('reject')
    expect(confirmReminder('कैंसल')).toBe('reject')
    expect(isAffirmative('kahan ja rahe ho')).toBe(false)
    expect(isNegative('banana')).toBe(false)
  })

  it('normalizes extra IST/seconds/dot formats in istToUtc', () => {
    const r1 = istToUtc('20:00 IST')
    expect(r1.getUTCHours()).toBe(14)
    expect(r1.getUTCMinutes()).toBe(30)
    const r2 = istToUtc('8 PM')
    expect(r2.getUTCHours()).toBe(14)
    expect(r2.getUTCMinutes()).toBe(30)
    const r3 = istToUtc('8.30 PM')
    expect(r3.getUTCHours()).toBe(15)
    expect(r3.getUTCMinutes()).toBe(0)
  })
})

describe('parseReminderFromText fallback', () => {
  const fixedUtc = new Date('2026-11-29T10:00:00.000Z') // 15:30 IST

  it('extracts English clock reminders', () => {
    const res = parseReminderFromText('Remind me to take medicine at 8 PM', fixedUtc)
    expect(res).toEqual({ task: 'take medicine', timeIst: '20:00', repeat: 'none' })
  })

  it('extracts relative minute reminders in IST', () => {
    const res = parseReminderFromText('Remind me in 10 minutes to drink water', fixedUtc)
    expect(res).toEqual({ task: 'drink water', timeIst: '15:40', repeat: 'none' })
  })

  it('extracts Hinglish and Devanagari reminders with daily repeat', () => {
    const rHi = parseReminderFromText('आज रात 8 बजे दवाई याद दिलाना', fixedUtc)
    expect(rHi).toEqual({ task: 'दवाई', timeIst: '20:00', repeat: 'none' })

    const rDaily = parseReminderFromText('roz subah 7 baje walk yaad dilana', fixedUtc)
    expect(rDaily).toEqual({ task: 'walk', timeIst: '07:00', repeat: 'daily' })
  })
})
