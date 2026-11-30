import { describe, it, expect } from 'vitest';
import {
  buildExotelConnectParams,
  buildExotelFlowUrl,
  isPublicCallbackUrl,
  normalizeExotelPhone,
} from '../src/reminders/outbound';
import { advanceReminderTime } from '../src/reminders/scheduler';
import { extractReminderIdFromCallback, expandPhoneVariants } from '../src/routes/exotelCallback';

describe('normalizeExotelPhone', () => {
  it('strips spaces and dashes while preserving + and digits', () => {
    expect(normalizeExotelPhone(' +91 98765-43210 ')).toBe('+919876543210');
    expect(normalizeExotelPhone('09876 543210')).toBe('09876543210');
  });
});

describe('isPublicCallbackUrl', () => {
  it('accepts public https/http URLs and rejects localhost or empty', () => {
    expect(isPublicCallbackUrl('https://hellohelp.onrender.com/exotel/outbound-callback')).toBe(true);
    expect(isPublicCallbackUrl('http://localhost:3000/exotel/outbound-callback')).toBe(false);
    expect(isPublicCallbackUrl('http://127.0.0.1:3000/exotel/outbound-callback')).toBe(false);
    expect(isPublicCallbackUrl('')).toBe(false);
  });
});

describe('buildExotelFlowUrl', () => {
  it('builds Singapore and India cluster ExoML URLs and respects overrides', () => {
    expect(buildExotelFlowUrl('hellohelp1', '1399850', 'api.exotel.com')).toBe(
      'http://my.exotel.com/hellohelp1/exoml/start_voice/1399850'
    );
    expect(buildExotelFlowUrl('hellohelp1', '1399850', 'api.in.exotel.com')).toBe(
      'http://my.in.exotel.com/hellohelp1/exoml/start_voice/1399850'
    );
    expect(buildExotelFlowUrl('hellohelp1', '1399850', 'api.exotel.com', 'https://custom.example/flow')).toBe(
      'https://custom.example/flow'
    );
  });
});

describe('buildExotelConnectParams', () => {
  it('uses recipient phone as From, ExoPhone as CallerId, and omits localhost callbacks', () => {
    const params = buildExotelConnectParams({
      toPhone: '+91 98765-43210',
      callerId: '08047291967',
      flowUrl: 'http://my.exotel.com/hellohelp1/exoml/start_voice/1399850',
      customField: 'reminder:abc-123',
      statusCallbackUrl: 'http://localhost:3000/exotel/outbound-callback',
    });
    expect(params.get('From')).toBe('+919876543210');
    expect(params.get('CallerId')).toBe('08047291967');
    expect(params.get('CallType')).toBe('trans');
    expect(params.get('Url')).toBe('http://my.exotel.com/hellohelp1/exoml/start_voice/1399850');
    expect(params.get('CustomField')).toBe('reminder:abc-123');
    expect(params.has('StatusCallback')).toBe(false);
  });

  it('includes StatusCallback when URL is public', () => {
    const params = buildExotelConnectParams({
      toPhone: '09876543210',
      callerId: '08047291967',
      flowUrl: 'http://my.exotel.com/hellohelp1/exoml/start_voice/1399850',
      statusCallbackUrl: 'https://hellohelp.onrender.com/exotel/outbound-callback?reminderId=1',
    });
    expect(params.get('StatusCallback')).toBe(
      'https://hellohelp.onrender.com/exotel/outbound-callback?reminderId=1'
    );
    expect(params.get('StatusCallbackContentType')).toBe('application/json');
  });
});

describe('advanceReminderTime', () => {
  it('returns null for one-shot reminders and advances daily/weekly reminders into the future', () => {
    expect(advanceReminderTime('2026-11-28T14:30:00.000Z', 'none')).toBeNull();
    const now = Date.parse('2026-11-28T14:31:00.000Z');
    expect(advanceReminderTime('2026-11-28T14:30:00.000Z', 'daily', now)).toBe(
      '2026-11-29T14:30:00.000Z'
    );
    expect(advanceReminderTime('2026-11-28T14:30:00.000Z', 'weekly', now)).toBe(
      '2026-12-05T14:30:00.000Z'
    );
  });
});

describe('extractReminderIdFromCallback', () => {
  it('extracts reminderId from query param or CustomField and ignores escalations', () => {
    expect(extractReminderIdFromCallback('rem-1', undefined)).toBe('rem-1');
    expect(extractReminderIdFromCallback(undefined, 'reminder:rem-2')).toBe('rem-2');
    expect(extractReminderIdFromCallback(undefined, 'escalation:con-1')).toBeNull();
    expect(extractReminderIdFromCallback(undefined, undefined)).toBeNull();
  });
});

describe('expandPhoneVariants', () => {
  it('expands Indian phone numbers into 10-digit, 0-prefixed, 91-prefixed, and +91-prefixed forms', () => {
    const variants = expandPhoneVariants(['09876543210']);
    expect(variants).toContain('09876543210');
    expect(variants).toContain('9876543210');
    expect(variants).toContain('+919876543210');
    expect(variants).toContain('919876543210');
  });
});
