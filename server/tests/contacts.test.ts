import { describe, it, expect } from 'vitest'
import {
  normalizeContactPhone,
  toPublicContact,
  validateContactCreate,
  validateContactUpdate,
} from '../src/db/contacts'

describe('normalizeContactPhone', () => {
  it('strips spaces, dashes, brackets and +91', () => {
    expect(normalizeContactPhone('+91 98765 43210')).toBe('919876543210')
    expect(normalizeContactPhone('98765-43210')).toBe('9876543210')
    expect(normalizeContactPhone('(098) 765-4321')).toBe('0987654321')
  })
  it('rejects too-short, too-long and non-string numbers', () => {
    expect(normalizeContactPhone('12345')).toBeNull()
    expect(normalizeContactPhone('12345678901234')).toBeNull()
    expect(normalizeContactPhone(9876543210 as unknown as string)).toBeNull()
  })
})

describe('validateContactCreate', () => {
  it('accepts a full contact and masks both numbers', () => {
    const r = validateContactCreate({
      user_phone: '919876543210',
      phone: '+91 99887 76655',
      name: 'Anita Sharma',
      relationship: 'beti',
      priority: 1,
      consent: true,
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.userPhoneMasked).toBe('919*******10')
      expect(r.value.phoneRaw).toBe('919988776655')
      expect(r.value.name).toBe('Anita Sharma')
      expect(r.value.consent).toBe(true)
    }
  })
  it('defaults priority to 1 and consent to false', () => {
    const r = validateContactCreate({
      user_phone: '9876543210',
      phone: '9988776655',
      name: 'Ramesh',
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.priority).toBe(1)
      expect(r.value.consent).toBe(false)
    }
  })
  it('rejects a missing name, bad phone and out-of-range priority', () => {
    expect(
      validateContactCreate({ user_phone: '9876543210', phone: '9988776655' }).ok
    ).toBe(false)
    expect(
      validateContactCreate({ user_phone: '9876543210', phone: '123', name: 'X' }).ok
    ).toBe(false)
    expect(
      validateContactCreate({
        user_phone: '9876543210',
        phone: '9988776655',
        name: 'X',
        priority: 99,
      }).ok
    ).toBe(false)
  })
})

describe('validateContactUpdate', () => {
  it('accepts a partial update and rejects an empty one', () => {
    const r = validateContactUpdate({ consent: true, priority: 2 })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ consent: true, priority: 2 })
    expect(validateContactUpdate({}).ok).toBe(false)
    expect(validateContactUpdate({ priority: 0 }).ok).toBe(false)
  })
})

describe('toPublicContact', () => {
  it('never exposes the contact raw phone', () => {
    const pub = toPublicContact({
      id: 'c1',
      user_phone_masked: '987*****10',
      phone_raw: '919988776655',
      phone_masked: '919*******55',
      name: 'Anita',
      relationship: 'beti',
      priority: 1,
      consent: true,
      created_at: '2026-11-25T00:00:00Z',
      updated_at: '2026-11-25T00:00:00Z',
    })
    expect(pub).not.toHaveProperty('phone_raw')
    expect(JSON.stringify(pub)).not.toContain('919988776655')
    expect(pub.phone_masked).toBe('919*******55')
  })
})
