import { describe, it, expect } from 'vitest'
import {
  MAX_CLARIFY_ATTEMPTS,
  CLARIFICATION_PROMPT_1,
  CLARIFICATION_PROMPT_2,
  ESCALATION_PROMPT,
  getClarificationPrompt,
  shouldEscalate,
  interpretEscalationAnswer,
} from '../src/ws/clarification'

describe('clarification escalation', () => {
  it('allows 3 attempts', () => {
    expect(MAX_CLARIFY_ATTEMPTS).toBe(3)
  })
  it('escalates prompts: repeat, then slower, then human help', () => {
    expect(getClarificationPrompt(1)).toBe(CLARIFICATION_PROMPT_1)
    expect(getClarificationPrompt(2)).toBe(CLARIFICATION_PROMPT_2)
    expect(getClarificationPrompt(3)).toBe(ESCALATION_PROMPT)
    expect(getClarificationPrompt(4)).toBe(ESCALATION_PROMPT)
  })
  it('returns no prompt for attempt 0', () => {
    expect(getClarificationPrompt(0)).toBe(null)
  })
  it('escalates only from attempt 3', () => {
    expect(shouldEscalate(1)).toBe(false)
    expect(shouldEscalate(2)).toBe(false)
    expect(shouldEscalate(3)).toBe(true)
    expect(shouldEscalate(4)).toBe(true)
  })
})

describe('interpretEscalationAnswer', () => {
  it('accepts haan / yes', () => {
    expect(interpretEscalationAnswer('haan')).toBe('accept')
    expect(interpretEscalationAnswer('yes please')).toBe('accept')
    expect(interpretEscalationAnswer('ji haan')).toBe('accept')
  })
  it('declines nahi / no', () => {
    expect(interpretEscalationAnswer('nahi')).toBe('decline')
    expect(interpretEscalationAnswer('no')).toBe('decline')
  })
  it('treats a fresh question as unclear, not as an answer', () => {
    expect(interpretEscalationAnswer('mujhe pension chahiye')).toBe('unclear')
    expect(interpretEscalationAnswer('dobara batao')).toBe('unclear')
  })
})
