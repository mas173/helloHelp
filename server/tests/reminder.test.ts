import { describe, it, expect } from 'vitest'
import { istToUtc, isAffirmative, isNegative } from '../src/reminders/parser'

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
