/**
 * The reasons HR picks from when rejecting, holding, or keeping a candidate for
 * the future, plus the reminder for people kept in the talent pool. Pure, so the
 * rules are tested without a page or a server.
 */

import type { AppNotification, Candidate } from './types';

export interface ReasonOption {
  key: string;
  label: string;
}

export const REJECT_REASONS: ReasonOption[] = [
  { key: 'weak_subject', label: 'Weak subject knowledge' },
  { key: 'weak_communication', label: 'Weak communication' },
  { key: 'failed_demo', label: 'Failed demo' },
  { key: 'salary_mismatch', label: 'Salary mismatch' },
  { key: 'not_eligible', label: 'Not eligible (qualification)' },
  { key: 'integrity', label: 'Integrity or ID concern' },
  { key: 'not_interested', label: 'Not interested' },
  { key: 'other', label: 'Other' },
];

export const HOLD_REASONS: ReasonOption[] = [
  { key: 'waiting_documents', label: 'Waiting for documents' },
  { key: 'waiting_vacancy', label: 'Waiting for vacancy' },
  { key: 'salary_pending', label: 'Salary discussion pending' },
  { key: 'asked_time', label: 'Candidate asked for time' },
  { key: 'comparing', label: 'Comparing candidates' },
  { key: 'other', label: 'Other' },
];

export const TALENT_POOL_LABEL = 'Talent pool – available later';
export const MIN_NOTE = 3;
export const MAX_NOTE = 1000;

const find = (list: ReasonOption[], key?: string) => list.find((r) => r.key === key);

export type ReasonResult =
  | { ok: true; key: string; label: string; note: string; text: string }
  | { ok: false; error: string };

/** A reason from a list plus a note. "Other" needs the note; the others need a short one as well. */
function checkReason(list: ReasonOption[], key: string | undefined, note: string | undefined, ask: string): ReasonResult {
  const opt = find(list, key);
  if (!opt) return { ok: false, error: ask };
  const n = (note ?? '').trim().slice(0, MAX_NOTE);
  if (n.length < MIN_NOTE) {
    return { ok: false, error: opt.key === 'other' ? 'Please write the reason.' : 'Please add a short note. Only your school sees it.' };
  }
  return { ok: true, key: opt.key, label: opt.label, note: n, text: `${opt.label} — ${n}` };
}

export const checkRejectReason = (key?: string, note?: string) => checkReason(REJECT_REASONS, key, note, 'Choose a reason for rejecting.');
export const checkHoldReason = (key?: string, note?: string) => checkReason(HOLD_REASONS, key, note, 'Choose why this candidate is on hold.');

/** The date a pooled candidate is available from: YYYY-MM-DD, today or later. */
export function checkAvailableFrom(value: string | undefined, nowIso: string): { ok: true; date: string } | { ok: false; error: string } {
  const d = (value ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) return { ok: false, error: 'Choose when this candidate will be available.' };
  if (d < nowIso.slice(0, 10)) return { ok: false, error: 'Choose a date that is today or later.' };
  return { ok: true, date: d };
}

/** The date this many months after `nowIso`, as YYYY-MM-DD. Used by the 1 / 3 / 6 / 12 month quick choices. */
export function monthsFromNow(months: number, nowIso: string): string {
  const d = new Date(nowIso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** People in the talent pool whose available-from date has come and who have not been reminded yet. */
export function poolDue(candidates: Candidate[], nowIso: string): Candidate[] {
  const today = nowIso.slice(0, 10);
  return candidates.filter((c) => c.talent_pool && !c.talent_pool.reminded_at && c.talent_pool.available_from.slice(0, 10) <= today);
}

/** The notice HR gets (once) for a pooled candidate who is now available. */
export function poolReminder(c: Candidate, userId: string, nowIso: string): AppNotification {
  return {
    id: `notif_pool_${c.id}_${userId}`,
    school_id: c.school_id,
    user_id: userId,
    kind: 'talent_pool_due',
    title: `${c.name} is available again`,
    body: `You kept ${c.name} in the talent pool until now (${c.talent_pool?.reason ?? 'no reason written'}). You can contact them again.`,
    href: `/candidate/${c.id}`,
    created_at: nowIso,
  };
}
