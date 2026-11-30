import { describe, it, expect } from 'vitest'
import {
  buildGeminiHistory,
  cleanSpokenText,
  dontKnowMessage,
  enforceMaleHindiGrammar,
  formatSchemeAnswer,
  isSchemeQuestion,
  normalizeSchemeKeywords,
} from '../src/pipeline/llm'
import { buildCallSummary } from '../src/ws/voiceHandler'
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

describe('normalizeSchemeKeywords', () => {
  it('strips punctuation and expands Devanagari scheme terms', () => {
    const kw = normalizeSchemeKeywords('वृद्धावस्था पेंशन का स्टेटस?')
    expect(kw).toContain('vridha')
    expect(kw).toContain('pension')
  })
  it('handles plural English scheme words', () => {
    const kw = normalizeSchemeKeywords('government schemes for seniors?')
    expect(kw).toContain('scheme')
    expect(kw).toContain('senior')
  })
})

describe('buildGeminiHistory', () => {
  it('drops leading model turns, merges consecutive same-role turns, and trims trailing user turn', () => {
    const out = buildGeminiHistory([
      { role: 'model', text: 'Greeting' },
      { role: 'user', text: 'Hi' },
      { role: 'model', text: 'Reply 1' },
      { role: 'model', text: 'Confirmation' },
      { role: 'user', text: 'Next pending' },
    ])
    expect(out).toEqual([
      { role: 'user', parts: [{ text: 'Hi' }] },
      { role: 'model', parts: [{ text: 'Reply 1\nConfirmation' }] },
    ])
  })
})

describe('buildCallSummary', () => {
  it('summarizes user queries and assistant reply', () => {
    const summary = buildCallSummary([
      { role: 'assistant', text: 'Namaste!', timestamp: '2026-11-29T00:00:00Z' },
      { role: 'user', text: 'Meri pension kab aayegi?', timestamp: '2026-11-29T00:00:05Z' },
      { role: 'assistant', text: 'Bank passbook dekhiye ya 14567 par call kijiye.', timestamp: '2026-11-29T00:00:07Z' },
    ])
    expect(summary).toContain('Meri pension kab aayegi?')
    expect(summary).toContain('14567')
  })
})

describe('enforceMaleHindiGrammar', () => {
  it('converts feminine first-person Hindi and Hinglish verbs to masculine forms', () => {
    expect(enforceMaleHindiGrammar('Main aapki madad kar sakti hoon aur abhi bata rahi hoon.')).toBe(
      'Main aapki madad kar sakta hoon aur abhi bata raha hoon.'
    )
    expect(enforceMaleHindiGrammar('Main abhi reminder set karungi.')).toBe(
      'Main abhi reminder set karunga.'
    )
    expect(enforceMaleHindiGrammar('मैं आपकी मदद कर सकती हूँ और अभी बता रही हूँ।')).toBe(
      'मैं आपकी मदद कर सकता हूँ और अभी बता रहा हूँ।'
    )
    expect(enforceMaleHindiGrammar('मैं अभी समझाऊँगी और करूँगी।')).toBe(
      'मैं अभी समझाऊँगा और करूँगा।'
    )
  })

  it('preserves second-person feminine forms when addressing a female caller', () => {
    expect(enforceMaleHindiGrammar('Aap bank ja sakti hain.')).toBe('Aap bank ja sakti hain.')
  })
})

describe('cleanSpokenText', () => {
  it('removes markdown, citations, bullets, and URLs for clean TTS speech', () => {
    const raw = '**Shramjeevi Exp** [1, 2]\n- Departs 10:30 AM from Patna\nSee https://indianrail.gov.in';
    expect(cleanSpokenText(raw)).toBe('Shramjeevi Exp Departs 10:30 AM from Patna See');
  })
})
