import { describe, it, expect } from 'vitest'
import {
  isEndRequest,
  isRepeatRequest,
  isSimplifyRequest,
  isCreateReminderRequest,
  isListRemindersRequest,
  isCancelReminderRequest,
  getLastModelAnswer,
} from '../src/ws/intents'

describe('isEndRequest', () => {
  it('detects goodbye phrases', () => {
    expect(isEndRequest('bas, dhanyavaad')).toBe(true)
    expect(isEndRequest('bye')).toBe(true)
    expect(isEndRequest('band karo')).toBe(true)
  })
  it('does not end on ordinary questions or words containing "bas"', () => {
    expect(isEndRequest('mujhe pension chahiye')).toBe(false)
    expect(isEndRequest('tell me basic banking details')).toBe(false)
    expect(isEndRequest('based on this what should I do')).toBe(false)
  })
})

describe('isRepeatRequest', () => {
  it('detects repeat phrases', () => {
    expect(isRepeatRequest('dobara batao')).toBe(true)
    expect(isRepeatRequest('repeat please')).toBe(true)
    expect(isRepeatRequest('phir se boliye')).toBe(true)
  })
  it('does not treat a simplify request as a plain repeat', () => {
    // "dobara samjhao" is simplify, not repeat — the handler checks
    // simplify first, so this distinction matters.
    expect(isRepeatRequest('dobara samjhao')).toBe(false)
  })
})

describe('isSimplifyRequest', () => {
  it('detects simplify phrases', () => {
    expect(isSimplifyRequest('simple mein batao')).toBe(true)
    expect(isSimplifyRequest('aasaan bhasha mein samjhao')).toBe(true)
    expect(isSimplifyRequest('samajh nahi aaya')).toBe(true)
    expect(isSimplifyRequest('dobara samjhao')).toBe(true)
  })
  it('does not simplify ordinary questions', () => {
    expect(isSimplifyRequest('mujhe pension chahiye')).toBe(false)
    expect(isSimplifyRequest('dobara batao')).toBe(false)
    expect(isSimplifyRequest('what is simple interest in bank')).toBe(false)
  })
})

describe('getLastModelAnswer', () => {
  it('returns the most recent model turn', () => {
    const history = [
      { role: 'user' as const, text: 'pension?' },
      { role: 'model' as const, text: 'First answer.' },
      { role: 'user' as const, text: 'aur?' },
      { role: 'model' as const, text: 'Second answer.' },
    ]
    expect(getLastModelAnswer(history)).toBe('Second answer.')
  })
  it('returns null when there is no model turn', () => {
    expect(getLastModelAnswer([])).toBe(null)
    expect(getLastModelAnswer([{ role: 'user' as const, text: 'hello' }])).toBe(null)
  })
})

describe('reminder creation, list and cancel intents (Roman & Devanagari)', () => {
  it('detects reminder creation requests without confusing list/cancel', () => {
    expect(isCreateReminderRequest('Remind me to take medicine at 8 PM')).toBe(true)
    expect(isCreateReminderRequest('आज रात 8 बजे दवाई याद दिलाना')).toBe(true)
    expect(isCreateReminderRequest('mere reminders batao')).toBe(false)
    expect(isCreateReminderRequest('dawai wala reminder cancel karo')).toBe(false)
  })

  it('detects Devanagari list and cancel reminder requests', () => {
    expect(isListRemindersRequest('मेरे रिमाइंडर बताओ')).toBe(true)
    expect(isCancelReminderRequest('दवाई वाला रिमाइंडर कैंसल करो')).toBe(true)
  })
})
