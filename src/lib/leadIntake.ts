/**
 * Turns an inbound lead (from a Meta lead ad or a generic webhook) into a lead
 * in the school's "Inbound leads" list, tagged with its source. Server only.
 * Someone the school already has (same phone or same email) is not added twice.
 */

import { db } from './db';
import { importLeads } from './leadActions';
import { phoneKey } from './leadLists';
import { getIntake, setIntakeList } from './leadSourceStore';
import type { CandidateSource } from './leadSources';
import type { LeadList } from './types';

export const INBOUND_LIST_NAME = 'Inbound leads';

export interface InboundLead {
  name?: string;
  phone?: string;
  email?: string;
  subject?: string;
  answers?: { q: string; a: string }[];
  source: CandidateSource;
  label: string;
}

export type IntakeResult = { ok: true; candidate_id: string } | { ok: false; duplicate?: boolean; error: string };

/** The school's "Inbound leads" list, made the first time it is needed. */
export function inboundList(schoolId: string): LeadList {
  const existing = db.getLeadLists(schoolId).find((l) => l.name === INBOUND_LIST_NAME);
  if (existing) return existing;
  const now = new Date().toISOString();
  const list: LeadList = {
    id: `ll_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    school_id: schoolId,
    name: INBOUND_LIST_NAME,
    created_by: 'Lead sources',
    created_at: now,
    updated_at: now,
    status: 'setup',
    on_good_fit: 'move_and_invite',
  };
  db.addLeadList(list);
  if (getIntake(schoolId)) setIntakeList(schoolId, list.id);
  return list;
}

export function addInboundLead(schoolId: string, lead: InboundLead): IntakeResult {
  const phone = (lead.phone ?? '').trim();
  const email = (lead.email ?? '').trim().toLowerCase();
  const name = (lead.name ?? '').trim();
  if (!name) return { ok: false, error: 'A name is needed.' };
  if (!phoneKey(phone)) return { ok: false, error: 'A usable phone number is needed.' };
  const people = db.getCandidatesBySchool(schoolId, { leads: 'include', notResponding: 'include' });
  if (email && people.some((c) => (c.email ?? '').trim().toLowerCase() === email)) {
    return { ok: false, duplicate: true, error: 'Already known (same email).' };
  }
  const list = inboundList(schoolId);
  const result = importLeads(list, [{ name, phone, email, subject: lead.subject, answers: lead.answers }], undefined);
  if (!result.added) return { ok: false, duplicate: true, error: result.skipped[0]?.why ? `Already known (${result.skipped[0].why}).` : 'Not added.' };
  const k = phoneKey(phone);
  const created = db.getCandidatesBySchool(schoolId, { leads: 'include', notResponding: 'include' })
    .find((c) => c.lead?.list_id === list.id && phoneKey(c.phone) === k);
  if (!created) return { ok: false, error: 'Not added.' };
  db.updateCandidate(schoolId, created.id, { source: lead.source, source_label: lead.label });
  if (list.status === 'done') db.updateLeadList(schoolId, list.id, { status: 'paused' });
  return { ok: true, candidate_id: created.id };
}
