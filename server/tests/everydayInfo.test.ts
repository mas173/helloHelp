import { describe, it, expect } from 'vitest'
import {
  EVERYDAY_TOPICS,
  answerInLanguage,
  findEverydayAnswer,
} from '../src/pipeline/everydayInfo'

describe('findEverydayAnswer', () => {
  it('finds the UPI topic', () => {
    const a = findEverydayAnswer('UPI se paise kaise bhejein')
    expect(a?.id).toBe('upi-payment')
    expect(a?.answerHi).toContain('UPI PIN')
    expect(a?.answerHi).toContain('OTP')
  })
  it('finds the pension-status topic', () => {
    const a = findEverydayAnswer('meri pension kab aayegi')
    expect(a?.id).toBe('pension-status')
    expect(a?.answerHi).toContain('14567')
  })
  it('finds the Jeevan Pramaan topic', () => {
    const a = findEverydayAnswer('jeevan pramaan kab dena hai')
    expect(a?.id).toBe('jeevan-pramaan')
  })
  it('finds the helplines topic', () => {
    const a = findEverydayAnswer('emergency helpline number batao')
    expect(a?.id).toBe('helplines')
    expect(a?.answerHi).toContain('112')
    expect(a?.answerHi).toContain('14567')
  })
  it('finds the lost phone/card topic', () => {
    const a = findEverydayAnswer('mera card kho gaya')
    expect(a?.id).toBe('lost-phone-card')
    expect(a?.answerHi).toContain('1930')
  })
  it('finds the electricity-bill topic', () => {
    const a = findEverydayAnswer('bijli ka bill kaise bharein')
    expect(a?.id).toBe('electricity-bill')
  })
  it('picks the topic with the most matching words', () => {
    // "pension" alone could be pension-status; "UPI payment" is unambiguous.
    const a = findEverydayAnswer('UPI payment kaise karein, paise bhejne hain')
    expect(a?.id).toBe('upi-payment')
  })
})

describe('findEverydayAnswer out of scope', () => {
  it('returns null for questions outside the curated topics', () => {
    expect(findEverydayAnswer('aaj mausam kaisa hai')).toBeNull()
    expect(findEverydayAnswer('cricket ka score kya hai')).toBeNull()
    expect(findEverydayAnswer('bank ka balance check karna hai')).toBeNull()
    expect(findEverydayAnswer('')).toBeNull()
  })
  it('does not answer a vague "kab" question as pension status', () => {
    expect(findEverydayAnswer('dawai kab leni hai')).toBeNull()
  })
})

describe('answerInLanguage', () => {
  it('answers in Hindi by default and English on request', () => {
    const a = findEverydayAnswer('UPI se paise kaise bhejein')!
    expect(answerInLanguage(a, 'hi')).toContain('UPI PIN')
    expect(answerInLanguage(a, 'en')).toContain('UPI PIN')
    expect(answerInLanguage(a, 'en')).toContain('Never share')
  })
})

describe('curated topics', () => {
  it('stays small: 5–8 topics, each with a source note', () => {
    expect(EVERYDAY_TOPICS.length).toBeGreaterThanOrEqual(5)
    expect(EVERYDAY_TOPICS.length).toBeLessThanOrEqual(8)
    for (const topic of EVERYDAY_TOPICS) {
      expect(topic.answerHi.length).toBeGreaterThan(50)
      expect(topic.answerEn.length).toBeGreaterThan(50)
      expect(topic.source.length).toBeGreaterThan(0)
      expect(topic.keywords.length).toBeGreaterThan(0)
    }
  })
  it('never tells the caller to share an OTP or PIN', () => {
    for (const topic of EVERYDAY_TOPICS) {
      // No instruction to hand over an OTP/PIN.
      expect(topic.answerHi).not.toContain('OTP batao')
      expect(topic.answerHi).not.toContain('OTP batayiye')
      expect(topic.answerHi).not.toContain('PIN batao')
      expect(topic.answerHi).not.toContain('PIN batayiye')
      expect(topic.answerHi).not.toContain('OTP de dijiye')
    }
    // The UPI answer warns the caller never to share them.
    const upi = EVERYDAY_TOPICS.find((t) => t.id === 'upi-payment')!
    expect(upi.answerHi).toContain('kabhi mat batayiye')
  })
})
