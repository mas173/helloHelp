import { describe, it, expect } from 'vitest'
import {
  CALL_RETENTION_DAYS,
  TRANSCRIPT_RETENTION_DAYS,
  retentionCutoff,
} from '../src/observability/retention'

describe('retention cutoffs', () => {
  const now = new Date('2026-11-26T12:00:00.000Z')

  it('computes the 90-day call cutoff', () => {
    expect(CALL_RETENTION_DAYS).toBe(90)
    expect(retentionCutoff(90, now)).toBe('2026-08-28T12:00:00.000Z')
  })
  it('computes the 7-day transcript cutoff', () => {
    expect(TRANSCRIPT_RETENTION_DAYS).toBe(7)
    expect(retentionCutoff(7, now)).toBe('2026-11-19T12:00:00.000Z')
  })
  it('transcripts are cleared well before calls are deleted', () => {
    const transcriptCutoff = new Date(retentionCutoff(TRANSCRIPT_RETENTION_DAYS, now))
    const callCutoff = new Date(retentionCutoff(CALL_RETENTION_DAYS, now))
    expect(transcriptCutoff.getTime()).toBeGreaterThan(callCutoff.getTime())
  })
})
