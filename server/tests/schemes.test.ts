import { describe, it, expect } from 'vitest'
import { dontKnowMessage, formatSchemeAnswer, isSchemeQuestion } from '../src/pipeline/llm'
import type { Scheme } from '../src/db/client'

function scheme(overrides: Partial<Scheme> = {}): Scheme {
  return {
    id: 's1',
    name: 'Elder Line — National Helpline for Senior Citizens',
    name_hindi: 'Elder Line — Varishth Nagrik Helpline',
    eligibility: 'Any senior citizen (60 years and above).',
    documents: 'No documents needed to call.',
    how_to_apply: 'Call 14567, free, 8 AM to 8 PM.',
    helpline: '14567',
    source_url: 'https://socialjustice.gov.in',
    language: 'hi',
    keywords: ['elder', 'helpline'],
    created_at: '2026-11-26T00:00:00Z',
    ...overrides,
  }
}

describe('formatSchemeAnswer', () => {
  it('includes the helpline and the source', () => {
    const msg = formatSchemeAnswer(scheme())
    expect(msg).toContain('Elder Line')
    expect(msg).toContain('Helpline: 14567')
    expect(msg).toContain('https://socialjustice.gov.in')
    expect(msg).toContain('Eligibility:')
  })
  it('leaves the helpline line out when there is none', () => {
    const msg = formatSchemeAnswer(scheme({ helpline: null }))
    expect(msg).not.toContain('Helpline:')
    expect(msg).toContain('Elder Line')
  })
  it('leaves the source line out when there is none', () => {
    const msg = formatSchemeAnswer(scheme({ source_url: null }))
    expect(msg).not.toContain('Source:')
  })
})

describe('isSchemeQuestion', () => {
  it('detects scheme questions in Hindi and English', () => {
    expect(isSchemeQuestion('pension kaise milegi')).toBe(true)
    expect(isSchemeQuestion('mujhe ayushman card chahiye')).toBe(true)
    expect(isSchemeQuestion('is there a government scheme for old people')).toBe(true)
    expect(isSchemeQuestion('atal pension yojana kya hai')).toBe(true)
  })
  it('does not fire on ordinary chat', () => {
    expect(isSchemeQuestion('aaj mausam kaisa hai')).toBe(false)
    expect(isSchemeQuestion('raat 8 baje dawai yaad dilana')).toBe(false)
    expect(isSchemeQuestion('meri yaadein batao')).toBe(false)
  })
})

describe('dontKnowMessage', () => {
  it('says plainly in Hindi that the information is not confirmed, and offers human help', () => {
    const msg = dontKnowMessage('hi')
    expect(msg).toContain('pakka jaankari nahi hai')
    expect(msg).toContain('parivar wale')
    expect(msg).toContain('Haan ya na boliye')
    // Never an invented answer, and never a scheme detail.
    expect(msg).not.toContain('14567')
    expect(msg).not.toContain('pension')
  })
  it('says the same in English', () => {
    const msg = dontKnowMessage('en')
    expect(msg).toContain("don't have confirmed information")
    expect(msg).toContain('family member')
    expect(msg).toContain('yes or no')
  })
})
