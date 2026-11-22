import { describe, it, expect } from 'vitest'
import { checkSafety } from '../src/pipeline/safety'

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
