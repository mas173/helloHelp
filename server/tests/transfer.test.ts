import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  buildTransferPayload,
  parseCallSetupResponse,
  requestTransfer,
  sendSessionEnd,
} from '../src/ws/exotelTransfer'

afterEach(() => {
  vi.unstubAllGlobals()
})

function mockFetchOnce(status: number, text: string) {
  return vi.fn().mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    text: async () => text,
  } as unknown as Response)
}

describe('parseCallSetupResponse', () => {
  it('extracts transfer and session_end URLs and tokens', () => {
    const cfg = parseCallSetupResponse({
      http_code: 200,
      response: {
        data: {
          webhook_config: {
            pre_agent_transfer: {
              url: 'https://ecc.example/session-transfer-to-agent',
              auth: { scheme: 'bearer', config: { token: 'tok-transfer' } },
            },
            session_end: {
              url: 'https://ecc.example/session-end',
              auth: { scheme: 'bearer', config: { token: 'tok-end' } },
            },
          },
        },
      },
    })
    expect(cfg).toEqual({
      transferUrl: 'https://ecc.example/session-transfer-to-agent',
      transferToken: 'tok-transfer',
      sessionEndUrl: 'https://ecc.example/session-end',
      sessionEndToken: 'tok-end',
    })
  })
  it('returns nulls for missing or malformed replies', () => {
    expect(parseCallSetupResponse({})).toEqual({
      transferUrl: null,
      transferToken: null,
      sessionEndUrl: null,
      sessionEndToken: null,
    })
    expect(parseCallSetupResponse(null)).toEqual({
      transferUrl: null,
      transferToken: null,
      sessionEndUrl: null,
      sessionEndToken: null,
    })
  })
})

describe('buildTransferPayload', () => {
  it('marks verified false and truncates a long summary to 200 chars', () => {
    const payload = buildTransferPayload('emergency', 'hi', 'x'.repeat(500))
    expect(payload.verified).toBe(false)
    expect(payload.summary.length).toBe(200)
    expect(payload.intent).toBe('emergency')
  })
  it('includes the contact name only when given', () => {
    expect(buildTransferPayload('human-help', 'en', 'need help')).not.toHaveProperty('contact_name')
    expect(buildTransferPayload('human-help', 'en', 'need help', 'Anita').contact_name).toBe('Anita')
  })
})

describe('requestTransfer', () => {
  const payload = buildTransferPayload('human-help', 'hi', 'samajh nahi aaya')

  it('accepts a 2xx response', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(200, '{}'))
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: true,
    })
  })
  it('treats Duplicate Request as accepted and does not retry', async () => {
    const fetchMock = mockFetchOnce(500, 'Duplicate Request')
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: true,
      duplicate: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('does not retry on 401 or voicebot-inactive', async () => {
    const fetchMock = mockFetchOnce(401, 'unauthorized')
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: false,
      reason: 'unauthorized',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const inactiveMock = mockFetchOnce(500, 'voicebot inactive')
    vi.stubGlobal('fetch', inactiveMock)
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: false,
      reason: 'inactive',
    })
    expect(inactiveMock).toHaveBeenCalledTimes(1)
  })
  it('retries once on timeout, then reports timeout', async () => {
    const timeoutErr = Object.assign(new Error('The operation was aborted'), {
      name: 'TimeoutError',
    })
    const fetchMock = vi.fn().mockRejectedValue(timeoutErr)
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: false,
      reason: 'timeout',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('retries once on timeout and accepts the retry', async () => {
    const timeoutErr = Object.assign(new Error('The operation was aborted'), {
      name: 'TimeoutError',
    })
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce({ status: 200, ok: true, text: async () => '{}' })
    vi.stubGlobal('fetch', fetchMock)
    await expect(requestTransfer('https://ecc.example/t', 'tok', payload)).resolves.toEqual({
      ok: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('sendSessionEnd', () => {
  it('returns true on 2xx and false on failure, never throws', async () => {
    vi.stubGlobal('fetch', mockFetchOnce(200, '{}'))
    await expect(sendSessionEnd('https://ecc.example/e', 'tok', 'call1')).resolves.toBe(true)

    vi.stubGlobal('fetch', mockFetchOnce(500, 'err'))
    await expect(sendSessionEnd('https://ecc.example/e', 'tok', 'call1')).resolves.toBe(false)

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')))
    await expect(sendSessionEnd('https://ecc.example/e', 'tok', 'call1')).resolves.toBe(false)
  })
  it('posts call_sid and Completed status with a bearer token', async () => {
    const fetchMock = mockFetchOnce(200, '{}')
    vi.stubGlobal('fetch', fetchMock)
    await sendSessionEnd('https://ecc.example/e', 'tok123', 'call9')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://ecc.example/e')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok123')
    expect(JSON.parse(init.body as string)).toEqual({ call_sid: 'call9', status: 'Completed' })
  })
})
