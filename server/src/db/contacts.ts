// Trusted contacts (Phase 3).
//
// A trusted contact is a family member / caregiver an elderly
// caller has named, with consent, to be reached when the assistant
// cannot help — after 3 failed understandings, or on an emergency.
// Only consent=true contacts, lowest priority number first, are
// ever used for escalation. The contact's raw phone is stored
// (escalation has to call it) but never leaves the server via the
// API — /api/contacts returns phone_masked only.

import { maskPhone } from '../config';
import { supabase } from './client';

export interface ContactRow {
  id: string;
  user_phone_masked: string;
  phone_raw: string;
  phone_masked: string;
  name: string;
  relationship: string | null;
  priority: number;
  consent: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicContact {
  id: string;
  user_phone_masked: string;
  phone_masked: string;
  name: string;
  relationship: string | null;
  priority: number;
  consent: boolean;
  created_at: string;
  updated_at: string;
}

export function toPublicContact(row: ContactRow): PublicContact {
  return {
    id: row.id,
    user_phone_masked: row.user_phone_masked,
    phone_masked: row.phone_masked,
    name: row.name,
    relationship: row.relationship,
    priority: row.priority,
    consent: row.consent,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Normalise a phone number to digits only. Accepts +91, spaces,
 * dashes and brackets. Returns null unless the result is 10–13
 * digits (a 10-digit Indian number, optionally with country code).
 */
export function normalizeContactPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return null;
  return digits;
}

// ─── Pure validators (exported for unit tests) ───────────────────────────────

type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function asPriority(value: unknown): number | null {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 10) return null;
  return value;
}

export interface ContactCreate {
  userPhoneMasked: string;
  phoneRaw: string;
  name: string;
  relationship: string | null;
  priority: number;
  consent: boolean;
}

export function validateContactCreate(body: unknown): Validation<ContactCreate> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const userPhone = normalizeContactPhone(b.user_phone);
  if (!userPhone) return { ok: false, error: 'user_phone must be a valid phone number' };
  const phoneRaw = normalizeContactPhone(b.phone);
  if (!phoneRaw) return { ok: false, error: 'phone must be a valid phone number' };
  const name = asNonEmptyString(b.name);
  if (!name) return { ok: false, error: 'name is required' };
  const relationship = asNonEmptyString(b.relationship);
  const priority = asPriority(b.priority);
  if (priority === null) return { ok: false, error: 'priority must be an integer 1–10' };
  const consent = b.consent === undefined ? false : b.consent;
  if (typeof consent !== 'boolean') return { ok: false, error: 'consent must be true or false' };
  return {
    ok: true,
    value: {
      userPhoneMasked: maskPhone(userPhone),
      phoneRaw,
      name,
      relationship,
      priority,
      consent,
    },
  };
}

export interface ContactUpdate {
  phoneRaw?: string;
  phoneMasked?: string;
  name?: string;
  relationship?: string | null;
  priority?: number;
  consent?: boolean;
}

export function validateContactUpdate(body: unknown): Validation<ContactUpdate> {
  const b = asRecord(body);
  if (!b) return { ok: false, error: 'Body must be a JSON object' };
  const out: ContactUpdate = {};
  if (b.phone !== undefined) {
    const phoneRaw = normalizeContactPhone(b.phone);
    if (!phoneRaw) return { ok: false, error: 'phone must be a valid phone number' };
    out.phoneRaw = phoneRaw;
    out.phoneMasked = maskPhone(phoneRaw);
  }
  if (b.name !== undefined) {
    const name = asNonEmptyString(b.name);
    if (!name) return { ok: false, error: 'name must not be empty' };
    out.name = name;
  }
  if (b.relationship !== undefined) {
    out.relationship = asNonEmptyString(b.relationship);
  }
  if (b.priority !== undefined) {
    const priority = asPriority(b.priority);
    if (priority === null) return { ok: false, error: 'priority must be an integer 1–10' };
    out.priority = priority;
  }
  if (b.consent !== undefined) {
    if (typeof b.consent !== 'boolean') return { ok: false, error: 'consent must be true or false' };
    out.consent = b.consent;
  }
  if (Object.keys(out).length === 0) return { ok: false, error: 'Nothing to update' };
  return { ok: true, value: out };
}

// ─── DB access (thin; failures return null/[] — never crash a call) ─────────

export async function getTopTrustedContact(userPhoneMasked: string): Promise<ContactRow | null> {
  try {
    const { data, error } = await supabase
      .from('contacts')
      .select('*')
      .eq('user_phone_masked', userPhoneMasked)
      .eq('consent', true)
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1)
      .single();
    if (error || !data) return null;
    return data as ContactRow;
  } catch {
    return null;
  }
}

export async function listContacts(userPhoneMasked?: string): Promise<ContactRow[]> {
  try {
    let query = supabase
      .from('contacts')
      .select('*')
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true });
    if (userPhoneMasked) query = query.eq('user_phone_masked', userPhoneMasked);
    const { data, error } = await query;
    if (error || !data) return [];
    return data as ContactRow[];
  } catch {
    return [];
  }
}
