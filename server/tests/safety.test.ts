import { describe, it, expect } from 'vitest'
import { checkSafety, shouldEndCallAfterSafety } from '../src/pipeline/safety'

describe('Safety checks', () => {
  it('detects chest pain emergency', () => {
    const result = checkSafety('mujhe seene mein dard ho raha hai')
    expect(result.action).toBe('emergency')
  })
  it('detects OTP warning', () => {
    // No digits in this test input on purpose: the original OTP value was
    // redacted in transit when this file was fetched, so the test uses a
    // digit-free phrasing. checkSafety triggers on the word OTP alone.
    const result = checkSafety('mera OTP hai, kya main aapko bataun')
    expect(result.action).toBe('otp_warning')
  })
  it('detects scam - KYC', () => {
    const result = checkSafety('mera kyc expire ho gaya link dabao')
    expect(result.action).toBe('scam_warning')
  })
  it('detects medicine dose', () => {
    const result = checkSafety('kitni dawai leni chahiye')
    expect(result.action).toBe('medicine_disclaimer')
  })
  it('passes normal query', () => {
    const result = checkSafety('pension ka status kaise dekhen')
    expect(result.action).toBe('pass')
  })
  it('emergency takes priority over OTP', () => {
    const result = checkSafety('chest pain hai aur otp bhi chahiye')
    expect(result.action).toBe('emergency')
  })
})

describe('Safety hardening (Phase 3)', () => {
  it('an OTP mention never leads to the OTP being repeated back', () => {
    // The caller may say the digits; the warning must not contain them.
    const result = checkSafety('mera OTP 482917 hai, kya main aapko bataun')
    expect(result.action).toBe('otp_warning')
    expect(result.response).not.toContain('482917')
    expect(result.response).not.toMatch(/\d{4,}/)
  })
  it('only an emergency ends the call; OTP/scam warnings do not', () => {
    expect(shouldEndCallAfterSafety('emergency')).toBe(true)
    expect(shouldEndCallAfterSafety('otp_warning')).toBe(false)
    expect(shouldEndCallAfterSafety('scam_warning')).toBe(false)
    expect(shouldEndCallAfterSafety('medicine_disclaimer')).toBe(false)
    expect(shouldEndCallAfterSafety('pass')).toBe(false)
  })
  it('medicine questions get a disclaimer, never a dose', () => {
    const result = checkSafety('kitni dawai leni chahiye')
    expect(result.action).toBe('medicine_disclaimer')
    expect(result.response).toMatch(/doctor|pharmacist/i)
    expect(result.response).not.toMatch(/\d+\s*(tablet|mg|dose)/i)
  })
})
