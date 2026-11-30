import { describe, it, expect, beforeEach } from 'vitest'
import {
  clearAlerts,
  getFailureCounts,
  getRecentAlerts,
  recordFailure,
} from '../src/observability/alerts'

beforeEach(() => {
  clearAlerts()
})

describe('provider failure alerts', () => {
  it('returns the most recent failure first', () => {
    recordFailure('stt', 'call1', 'Sarvam STT HTTP 500')
    recordFailure('llm', 'call1', 'LLM timeout')
    const recent = getRecentAlerts()
    expect(recent).toHaveLength(2)
    expect(recent[0]?.provider).toBe('llm')
    expect(recent[1]?.provider).toBe('stt')
    expect(recent[0]?.message).toBe('LLM timeout')
  })
  it('counts failures per provider in the last 24 hours', () => {
    recordFailure('stt', 'call1', 'a')
    recordFailure('stt', 'call2', 'b')
    recordFailure('tts', 'call1', 'c')
    expect(getFailureCounts(24)).toEqual({ stt: 2, tts: 1 })
    expect(getFailureCounts(24).llm).toBeUndefined()
  })
  it('caps the buffer at 100 events, keeping the newest', () => {
    for (let i = 0; i < 105; i++) recordFailure('llm', `call${i}`, `fail ${i}`)
    const recent = getRecentAlerts(200)
    expect(recent).toHaveLength(100)
    expect(recent[0]?.callId).toBe('call104')
    expect(recent[99]?.callId).toBe('call5')
  })
  it('respects the limit argument', () => {
    recordFailure('stt', 'call1', 'a')
    recordFailure('stt', 'call2', 'b')
    expect(getRecentAlerts(1)).toHaveLength(1)
  })
})
