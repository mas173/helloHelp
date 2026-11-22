import { describe, it, expect } from 'vitest'
import {
  detectLanguageFromTranscript,
  normalizeSttLanguage,
  resolveCallLanguage,
  resolveTtsLanguageCode,
  resolveSttLanguageCode,
  isLanguageUncertain,
  interpretLanguageAnswer,
} from '../src/pipeline/language'

describe('detectLanguageFromTranscript', () => {
  it('detects Devanagari Hindi', () => {
    expect(detectLanguageFromTranscript('मुझे अपनी पेंशन का स्टेटस चाहिए')).toBe('hi')
  })
  it('detects Hinglish', () => {
    expect(detectLanguageFromTranscript('mujhe apni pension ka status check karna hai')).toBe('hinglish')
  })
  it('detects Indian English', () => {
    expect(detectLanguageFromTranscript('How do I send money by UPI?')).toBe('en')
  })
  it('detects Bhojpuri-influenced Hindi as hinglish, not unknown', () => {
    expect(detectLanguageFromTranscript('hamra dawai kab khaaye ke ba')).toBe('hinglish')
  })
  it('detects Maithili-influenced Hindi as hinglish, not unknown', () => {
    expect(detectLanguageFromTranscript('hamar pension kab aait')).toBe('hinglish')
  })
  it('detects code-switched Hinglish', () => {
    expect(
      detectLanguageFromTranscript('Mujhe bank ka balance check karna hai, but application open nahi ho raha')
    ).toBe('hinglish')
  })
  it('detects a single Hinglish word in a short utterance', () => {
    expect(detectLanguageFromTranscript('haan')).toBe('hinglish')
  })
  it('returns unknown for empty or no-signal text', () => {
    expect(detectLanguageFromTranscript('')).toBe('unknown')
    expect(detectLanguageFromTranscript('   ')).toBe('unknown')
  })
})

describe('normalizeSttLanguage', () => {
  it('maps provider codes to session languages', () => {
    expect(normalizeSttLanguage('hi-IN')).toBe('hi')
    expect(normalizeSttLanguage('hi')).toBe('hi')
    expect(normalizeSttLanguage('en-IN')).toBe('en')
    expect(normalizeSttLanguage('en')).toBe('en')
    expect(normalizeSttLanguage('hinglish')).toBe('hinglish')
  })
  it('returns unknown for empty or unrecognised codes', () => {
    expect(normalizeSttLanguage('')).toBe('unknown')
    expect(normalizeSttLanguage('xx-YY')).toBe('unknown')
  })
})

describe('resolveTtsLanguageCode', () => {
  it('maps hi and hinglish to hi-IN, en to en-IN', () => {
    expect(resolveTtsLanguageCode('hi')).toBe('hi-IN')
    expect(resolveTtsLanguageCode('hinglish')).toBe('hi-IN')
    expect(resolveTtsLanguageCode('en')).toBe('en-IN')
  })
  it('defaults unknown languages to hi-IN', () => {
    expect(resolveTtsLanguageCode('unknown')).toBe('hi-IN')
    expect(resolveTtsLanguageCode('')).toBe('hi-IN')
  })
})

describe('resolveSttLanguageCode', () => {
  it('uses the known session language as the hint', () => {
    expect(resolveSttLanguageCode('hi-IN', 'saaras:v2', 'en')).toBe('en-IN')
    expect(resolveSttLanguageCode('hi-IN', 'saaras:v2', 'hinglish')).toBe('hi-IN')
    expect(resolveSttLanguageCode('en-IN', 'saaras:v2', 'hi')).toBe('hi-IN')
  })
  it('falls back to the configured language without a hint', () => {
    expect(resolveSttLanguageCode('hi-IN', 'saaras:v2')).toBe('hi-IN')
    expect(resolveSttLanguageCode('en-IN', 'saaras:v2')).toBe('en-IN')
  })
  it('treats auto as hi-IN on Saaras v2', () => {
    expect(resolveSttLanguageCode('auto', 'saaras:v2')).toBe('hi-IN')
  })
  it('passes auto through on Saaras v4', () => {
    expect(resolveSttLanguageCode('auto', 'saaras:v4')).toBe('auto')
  })
})

describe('resolveCallLanguage', () => {
  it('prefers the STT language when known', () => {
    expect(resolveCallLanguage('hi', 'en', 0.9, 'en')).toEqual({ language: 'en', confirmed: true })
    expect(resolveCallLanguage('en', 'hi', 0.9, 'hinglish')).toEqual({ language: 'hi', confirmed: true })
  })
  it('falls back to the transcript language when STT reports none', () => {
    expect(resolveCallLanguage('hi', 'unknown', 0.9, 'en')).toEqual({ language: 'en', confirmed: false })
    expect(resolveCallLanguage('hi', 'unknown', 0.9, 'hinglish')).toEqual({ language: 'hinglish', confirmed: false })
  })
  it('keeps the current language when nothing is known', () => {
    expect(resolveCallLanguage('hi', 'unknown', 0.9, 'unknown')).toEqual({ language: 'hi', confirmed: false })
  })
  it('counts Devanagari Hindi as confirmed even without STT', () => {
    expect(resolveCallLanguage('hi', 'unknown', 0.5, 'hi')).toEqual({ language: 'hi', confirmed: true })
  })
  it('does not count a low-confidence STT result as confirmed', () => {
    expect(resolveCallLanguage('hi', 'en', 0.5, 'en')).toEqual({ language: 'en', confirmed: false })
  })
})

describe('isLanguageUncertain', () => {
  it('is uncertain on low STT confidence', () => {
    expect(isLanguageUncertain(0.5, 'hi', 'hi')).toBe(true)
  })
  it('is uncertain when the transcript has no language signal', () => {
    expect(isLanguageUncertain(0.9, 'hi', 'unknown')).toBe(true)
  })
  it('is uncertain when STT and transcript disagree across families', () => {
    expect(isLanguageUncertain(0.9, 'hi', 'en')).toBe(true)
    expect(isLanguageUncertain(0.9, 'en', 'hi')).toBe(true)
  })
  it('is certain when STT and transcript agree, hi vs hinglish included', () => {
    expect(isLanguageUncertain(0.9, 'hi', 'hinglish')).toBe(false)
    expect(isLanguageUncertain(0.9, 'hi', 'hi')).toBe(false)
    expect(isLanguageUncertain(0.9, 'en', 'en')).toBe(false)
  })
})

describe('interpretLanguageAnswer', () => {
  it('interprets Hindi and English answers', () => {
    expect(interpretLanguageAnswer('Hindi mein')).toBe('hi')
    expect(interpretLanguageAnswer('English please')).toBe('en')
    expect(interpretLanguageAnswer('हिंदी में बात कीजिए')).toBe('hi')
  })
  it('falls back to the language the answer was spoken in', () => {
    expect(interpretLanguageAnswer('haan')).toBe('hinglish')
    expect(interpretLanguageAnswer('yes please')).toBe('en')
  })
  it('returns null when the answer says nothing about language', () => {
    expect(interpretLanguageAnswer('')).toBe(null)
  })
})
