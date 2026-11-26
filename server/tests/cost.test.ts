import { describe, it, expect } from 'vitest'
import {
  emptyUsage,
  estimateCost,
  formatInr,
  pcmBytesToSeconds,
  SARVAM_STT_INR_PER_MINUTE,
  SARVAM_TTS_INR_PER_1000_CHARS,
} from '../src/pipeline/cost'

describe('estimateCost', () => {
  it('charges STT by the minute at the published rate', () => {
    const cost = estimateCost({ ...emptyUsage(), sttSeconds: 300 })
    expect(cost.sttInr).toBe(5 * SARVAM_STT_INR_PER_MINUTE)
    expect(cost.sttInr).toBe(2.45)
    expect(cost.ttsInr).toBe(0)
    expect(cost.geminiInr).toBe(0)
    expect(cost.totalInr).toBe(2.45)
  })
  it('charges TTS by the thousand characters', () => {
    const cost = estimateCost({ ...emptyUsage(), ttsChars: 2000 })
    expect(cost.ttsInr).toBe(2 * SARVAM_TTS_INR_PER_1000_CHARS)
  })
  it('charges Gemini by the million tokens, input and output separately', () => {
    const cost = estimateCost({
      ...emptyUsage(),
      geminiInputTokens: 1_000_000,
      geminiOutputTokens: 1_000_000,
    })
    // $0.75 + $3.75 = $4.50 at ₹88 = ₹396.00
    expect(cost.geminiInr).toBe(396)
    expect(cost.totalInr).toBe(396)
  })
  it('is zero for zero usage and rounds to paise', () => {
    expect(estimateCost(emptyUsage())).toEqual({ sttInr: 0, ttsInr: 0, geminiInr: 0, totalInr: 0 })
    const cost = estimateCost({ ...emptyUsage(), sttSeconds: 1 })
    expect(cost.sttInr).toBe(0.01) // 0.49/60 = 0.00816… → ₹0.01
  })
  it('matches the plan example: a 5-minute call is about ₹2.45 STT', () => {
    const cost = estimateCost({ ...emptyUsage(), sttSeconds: 300, ttsChars: 650 })
    expect(cost.totalInr).toBeCloseTo(2.45 + 1.95, 2)
  })
})

describe('formatInr', () => {
  it('formats with two decimals and the rupee sign', () => {
    expect(formatInr(2.45)).toBe('₹2.45')
    expect(formatInr(0)).toBe('₹0.00')
  })
})

describe('pcmBytesToSeconds', () => {
  it('converts 16-bit mono PCM bytes to seconds at 8 kHz', () => {
    expect(pcmBytesToSeconds(16000)).toBe(1)
    expect(pcmBytesToSeconds(8000)).toBe(0.5)
    expect(pcmBytesToSeconds(0)).toBe(0)
  })
})
