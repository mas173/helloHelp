import { describe, it, expect } from 'vitest'
import {
  EXOTEL_CHUNK_UNIT_BYTES,
  EXOTEL_MAX_CHUNK_BYTES,
  EXOTEL_MIN_CHUNK_BYTES,
  buildClearMessage,
  buildMarkMessage,
  buildMediaMessage,
  buildBotWsUrl,
  chunkPcmForExotel,
  decodeBase64Pcm,
  isAlphanumericToken,
  parseExotelMessage,
} from '../src/ws/exotelProtocol'
import {
  clearExotelTokensForTest,
  consumeExotelToken,
  createExotelToken,
  registerExotelToken,
} from '../src/ws/exotelTokens'

const SAMPLE_PCM = Buffer.from([0, 0, 1, 0, 255, 127, 0, 128])
const SAMPLE_B64 = SAMPLE_PCM.toString('base64')

describe('isAlphanumericToken', () => {
  it('accepts letters and digits only', () => {
    expect(isAlphanumericToken('hellohelp123')).toBe(true)
    expect(isAlphanumericToken('ABCdef012')).toBe(true)
  })
  it('rejects hyphens, underscores, dots and empty strings', () => {
    expect(isAlphanumericToken('hello-help')).toBe(false)
    expect(isAlphanumericToken('hello_help')).toBe(false)
    expect(isAlphanumericToken('hello.help')).toBe(false)
    expect(isAlphanumericToken('')).toBe(false)
  })
})

describe('buildBotWsUrl', () => {
  it('maps https to wss and keeps the token in the path', () => {
    expect(buildBotWsUrl('https://app.example.com', 'abc123')).toBe(
      'wss://app.example.com/ws/voice/abc123'
    )
  })
  it('maps http to ws and strips a trailing slash', () => {
    expect(buildBotWsUrl('http://localhost:3000/', 'tok1')).toBe(
      'ws://localhost:3000/ws/voice/tok1'
    )
  })
})

describe('decodeBase64Pcm', () => {
  it('decodes valid base64 PCM', () => {
    expect(decodeBase64Pcm(SAMPLE_B64)?.equals(SAMPLE_PCM)).toBe(true)
  })
  it('rejects empty, non-base64 and odd-length audio', () => {
    expect(decodeBase64Pcm('')).toBeNull()
    expect(decodeBase64Pcm('not base64!')).toBeNull()
    expect(decodeBase64Pcm(Buffer.from([1, 2, 3]).toString('base64'))).toBeNull()
  })
})

describe('parseExotelMessage', () => {
  it('parses connected', () => {
    expect(parseExotelMessage(JSON.stringify({ event: 'connected' }))).toEqual({
      event: 'connected',
      streamSid: undefined,
    })
  })
  it('parses start with call_setup_url and sample rate', () => {
    const msg = parseExotelMessage(
      JSON.stringify({
        event: 'start',
        sequence_number: '1',
        stream_sid: 'sid1',
        start: {
          stream_sid: 'sid1',
          call_sid: 'call1',
          leg_sid: 'leg1',
          account_sid: 'acc1',
          from: '09000000001',
          to: '08000000002',
          custom_parameters: { call_setup_url: 'https://ecc.example/session-start?x=1' },
          media_format: { encoding: 'base64', sample_rate: '8000', bit_rate: '128kbps' },
        },
      })
    )
    expect(msg).toMatchObject({
      event: 'start',
      streamSid: 'sid1',
      callSid: 'call1',
      from: '09000000001',
      to: '08000000002',
      callSetupUrl: 'https://ecc.example/session-start?x=1',
      sampleRate: 8000,
    })
  })
  it('defaults sample rate to 8000 when media_format is missing', () => {
    const msg = parseExotelMessage(
      JSON.stringify({ event: 'start', stream_sid: 'sid1', start: { stream_sid: 'sid1' } })
    )
    expect(msg).toMatchObject({ event: 'start', sampleRate: 8000 })
  })
  it('parses media with decoded PCM payload', () => {
    const msg = parseExotelMessage(
      JSON.stringify({
        event: 'media',
        sequence_number: '3',
        stream_sid: 'sid1',
        media: { chunk: '2', timestamp: '10', payload: SAMPLE_B64 },
      })
    )
    expect(msg?.event).toBe('media')
    if (msg?.event === 'media') {
      expect(msg.payload.equals(SAMPLE_PCM)).toBe(true)
      expect(msg.chunk).toBe('2')
    }
  })
  it('parses dtmf, mark and stop', () => {
    expect(
      parseExotelMessage(
        JSON.stringify({ event: 'dtmf', stream_sid: 'sid1', dtmf: { digit: '5', duration: '200' } })
      )
    ).toMatchObject({ event: 'dtmf', digit: '5', duration: '200' })
    expect(
      parseExotelMessage(
        JSON.stringify({ event: 'mark', stream_sid: 'sid1', mark: { name: 'greeting-done' } })
      )
    ).toMatchObject({ event: 'mark', name: 'greeting-done' })
    expect(
      parseExotelMessage(
        JSON.stringify({
          event: 'stop',
          stream_sid: 'sid1',
          stop: { call_sid: 'call1', reason: 'call ended' },
        })
      )
    ).toMatchObject({ event: 'stop', reason: 'call ended' })
  })
  it('returns null for bad JSON, unknown events, missing stream_sid and bad audio', () => {
    expect(parseExotelMessage('not json')).toBeNull()
    expect(parseExotelMessage(JSON.stringify({ event: 'nope', stream_sid: 'sid1' }))).toBeNull()
    expect(parseExotelMessage(JSON.stringify({ event: 'media', media: { payload: SAMPLE_B64 } }))).toBeNull()
    expect(
      parseExotelMessage(
        JSON.stringify({ event: 'media', stream_sid: 'sid1', media: { payload: '!!!' } })
      )
    ).toBeNull()
  })
})

describe('build outbound messages', () => {
  it('media round-trips through parseExotelMessage', () => {
    const text = buildMediaMessage('sid1', SAMPLE_PCM)
    const parsed = parseExotelMessage(text)
    expect(parsed?.event).toBe('media')
    if (parsed?.event === 'media') expect(parsed.payload.equals(SAMPLE_PCM)).toBe(true)
  })
  it('mark and clear carry the stream_sid', () => {
    expect(JSON.parse(buildMarkMessage('sid1', 'greeting-done'))).toEqual({
      event: 'mark',
      stream_sid: 'sid1',
      mark: { name: 'greeting-done' },
    })
    expect(JSON.parse(buildClearMessage('sid1'))).toEqual({ event: 'clear', stream_sid: 'sid1' })
  })
})

describe('chunkPcmForExotel', () => {
  it('returns [] for empty audio', () => {
    expect(chunkPcmForExotel(Buffer.alloc(0))).toEqual([])
  })
  it('pads a short chunk with silence to a multiple of 320 bytes', () => {
    const chunks = chunkPcmForExotel(Buffer.alloc(1000, 1))
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.length).toBe(1280)
    expect(chunks[0]!.subarray(1000).every((b) => b === 0)).toBe(true)
  })
  it('splits 3200 bytes exactly, with no padding', () => {
    const chunks = chunkPcmForExotel(Buffer.alloc(3200, 2))
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.length).toBe(3200)
  })
  it('splits longer audio into 3200-byte chunks plus a padded tail', () => {
    const chunks = chunkPcmForExotel(Buffer.alloc(3200 + 100, 3))
    expect(chunks).toHaveLength(2)
    expect(chunks[0]!.length).toBe(3200)
    expect(chunks[1]!.length).toBe(320)
  })
  it('every chunk is a multiple of 320 bytes and within 320-100000 bytes', () => {
    const chunks = chunkPcmForExotel(Buffer.alloc(12345, 4))
    for (const chunk of chunks) {
      expect(chunk.length % EXOTEL_CHUNK_UNIT_BYTES).toBe(0)
      expect(chunk.length).toBeGreaterThanOrEqual(EXOTEL_CHUNK_UNIT_BYTES)
      expect(chunk.length).toBeLessThanOrEqual(EXOTEL_MAX_CHUNK_BYTES)
      expect(chunk.length).toBeLessThanOrEqual(EXOTEL_MIN_CHUNK_BYTES)
    }
  })
})

describe('exotel tokens', () => {
  it('creates an alphanumeric token that can be consumed exactly once', () => {
    clearExotelTokensForTest()
    const token = createExotelToken()
    expect(isAlphanumericToken(token)).toBe(true)
    expect(consumeExotelToken(token)).toBe(true)
    expect(consumeExotelToken(token)).toBe(false)
  })
  it('rejects unknown tokens and accepts registered ones once', () => {
    clearExotelTokensForTest()
    expect(consumeExotelToken('neverregistered1')).toBe(false)
    registerExotelToken('abc123')
    expect(consumeExotelToken('abc123')).toBe(true)
    expect(consumeExotelToken('abc123')).toBe(false)
  })
})
