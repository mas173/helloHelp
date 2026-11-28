import { describe, it, expect } from 'vitest'
import {
  validateCallEvent,
  validateIncomingCall,
  validateOutboundCall,
  validateVoiceRespond,
  validateVoiceSpeak,
  validateVoiceTranscribe,
} from '../src/routes/voice'

const PCM_B64 = Buffer.from([0, 0, 1, 0, 255, 127]).toString('base64')

describe('validateIncomingCall', () => {
  it('accepts from/to, with an optional callSid', () => {
    const r = validateIncomingCall({ from: '919876543210', to: '08012345678', callSid: 'call1' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ from: '919876543210', to: '08012345678', callSid: 'call1' })
  })
  it('rejects a missing from or to', () => {
    expect(validateIncomingCall({ to: '08012345678' }).ok).toBe(false)
    expect(validateIncomingCall({ from: '919876543210' }).ok).toBe(false)
    expect(validateIncomingCall('nope').ok).toBe(false)
  })
})

describe('validateCallEvent', () => {
  it('accepts callId and event', () => {
    const r = validateCallEvent({ callId: 'call1', event: 'ended' })
    expect(r.ok).toBe(true)
  })
  it('rejects a missing event', () => {
    expect(validateCallEvent({ callId: 'call1' }).ok).toBe(false)
  })
})

describe('validateVoiceRespond', () => {
  it('accepts a transcript with history, dropping malformed turns', () => {
    const r = validateVoiceRespond({
      transcript: 'Meri pension kab aayegi?',
      history: [
        { role: 'user', text: 'Namaste' },
        { role: 'bad', text: 'nope' },
        { role: 'model', text: 'Namaste, kaise madad karun?' },
      ],
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.transcript).toBe('Meri pension kab aayegi?')
      expect(r.value.history).toEqual([
        { role: 'user', text: 'Namaste' },
        { role: 'model', text: 'Namaste, kaise madad karun?' },
      ])
    }
  })
  it('rejects an empty transcript', () => {
    expect(validateVoiceRespond({ transcript: '   ' }).ok).toBe(false)
    expect(validateVoiceRespond({}).ok).toBe(false)
  })
})

describe('validateVoiceSpeak', () => {
  it('defaults the language to hi-IN', () => {
    const r = validateVoiceSpeak({ text: 'Namaste' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.language).toBe('hi-IN')
  })
  it('keeps an explicit language and rejects empty text', () => {
    const r = validateVoiceSpeak({ text: 'Hello', language: 'en-IN' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.language).toBe('en-IN')
    expect(validateVoiceSpeak({ text: '' }).ok).toBe(false)
  })
})

describe('validateVoiceTranscribe', () => {
  it('accepts valid base64 PCM', () => {
    const r = validateVoiceTranscribe({ audioBase64: PCM_B64, callId: 'call1' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.audio.length).toBe(6)
  })
  it('rejects bad base64 and odd-length audio', () => {
    expect(validateVoiceTranscribe({ audioBase64: '!!!' }).ok).toBe(false)
    expect(validateVoiceTranscribe({ audioBase64: Buffer.from([1, 2, 3]).toString('base64') }).ok).toBe(false)
    expect(validateVoiceTranscribe({}).ok).toBe(false)
  })
})

describe('validateOutboundCall', () => {
  it('accepts valid mobile numbers and strips formatting', () => {
    const r = validateOutboundCall({ to: '+91 98765-43210', customField: 'test-1' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ to: '+919876543210', customField: 'test-1' })
  })
  it('rejects missing or invalid phone numbers', () => {
    expect(validateOutboundCall({}).ok).toBe(false)
    expect(validateOutboundCall({ to: '12345' }).ok).toBe(false)
  })
})
