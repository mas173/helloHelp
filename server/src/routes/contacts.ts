// /api/contacts (Phase 3) — trusted-contact CRUD, behind the /api
// API key (index.ts). A caregiver adds a contact for an elderly
// caller; the caller is identified by user_phone (full number in
// the request, stored masked only). The contact's raw number is
// stored for escalation calls, but the API never returns it —
// responses carry phone_masked only. Only consent=true contacts
// are used for escalation (see db/contacts.ts).

import { Router, Request, Response } from 'express';
import { maskPhone } from '../config';
import { supabase } from '../db/client';
import {
  listContacts,
  toPublicContact,
  validateContactCreate,
  validateContactUpdate,
  type ContactRow,
} from '../db/contacts';
import logger from '../logger';

const router = Router();
const log = logger.child({ component: 'contacts-api' });

// GET /api/contacts?user_phone_masked=987*****10
router.get('/contacts', async (req: Request, res: Response) => {
  const userPhoneMasked = req.query['user_phone_masked'] as string | undefined;
  const rows = await listContacts(userPhoneMasked);
  res.json({ data: rows.map(toPublicContact), count: rows.length });
});

// POST /api/contacts
router.post('/contacts', async (req: Request, res: Response) => {
  const result = validateContactCreate(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const v = result.value;
  const { data, error } = await supabase
    .from('contacts')
    .insert({
      user_phone_masked: v.userPhoneMasked,
      phone_raw: v.phoneRaw,
      phone_masked: maskPhone(v.phoneRaw),
      name: v.name,
      relationship: v.relationship,
      priority: v.priority,
      consent: v.consent,
    })
    .select()
    .single();
  if (error || !data) {
    log.error({ err: error }, 'Failed to create contact');
    res.status(500).json({ error: 'Database error' });
    return;
  }
  res.status(201).json(toPublicContact(data as ContactRow));
});

// GET /api/contacts/:id
router.get('/contacts/:id', async (req: Request, res: Response) => {
  const { data, error } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', req.params['id'] as string)
    .single();
  if (error || !data) {
    res.status(404).json({ error: 'Contact not found' });
    return;
  }
  res.json(toPublicContact(data as ContactRow));
});

// PATCH /api/contacts/:id
router.patch('/contacts/:id', async (req: Request, res: Response) => {
  const result = validateContactUpdate(req.body);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const v = result.value;
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (v.phoneRaw) {
    updates.phone_raw = v.phoneRaw;
    updates.phone_masked = v.phoneMasked;
  }
  if (v.name !== undefined) updates.name = v.name;
  if (v.relationship !== undefined) updates.relationship = v.relationship;
  if (v.priority !== undefined) updates.priority = v.priority;
  if (v.consent !== undefined) updates.consent = v.consent;
  const { data, error } = await supabase
    .from('contacts')
    .update(updates)
    .eq('id', req.params['id'] as string)
    .select()
    .single();
  if (error || !data) {
    log.error({ err: error }, 'Failed to update contact');
    res.status(500).json({ error: 'Database error' });
    return;
  }
  res.json(toPublicContact(data as ContactRow));
});

// DELETE /api/contacts/:id
router.delete('/contacts/:id', async (req: Request, res: Response) => {
  const { error } = await supabase
    .from('contacts')
    .delete()
    .eq('id', req.params['id'] as string);
  if (error) {
    log.error({ err: error }, 'Failed to delete contact');
    res.status(500).json({ error: 'Database error' });
    return;
  }
  res.json({ ok: true });
});

export default router;
