/**
 * A school's prepaid minute balance and its top-ups. The balance is everything
 * paid for or given, less the minutes of every prepaid call. Server only.
 */

import { db } from './db';
import { cleanUtr, EMPTY_PLATFORM_BILLING, invoiceNumber, quote } from './callTopups';
import { pricePerMinuteOf, STANDARD_PRICE_PER_MINUTE_INR } from './screeningCall';
import { istDate } from './screeningFlow';
import type { CallTopup, PlatformBilling, School } from './types';

export const platformBilling = (): PlatformBilling => db.getPlatformBilling() ?? EMPTY_PLATFORM_BILLING;

export function minutesLeft(schoolId: string): number {
  db.syncCallCharges(schoolId);
  const bought = db.getCallTopups(schoolId).filter((t) => t.status === 'paid').reduce((n, t) => n + t.minutes, 0);
  const used = db.getCallCharges(schoolId).filter((c) => c.pay === 'prepaid').reduce((n, c) => n + c.minutes, 0);
  return bought - used;
}

/** True only for a prepaid school with nothing left: its calls must wait. */
export function outOfMinutes(schoolId: string): boolean {
  return db.getSchoolById(schoolId)?.call_payment_mode === 'prepaid' && minutesLeft(schoolId) <= 0;
}

const newId = () => `top_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

type Result = { ok: true; topup: CallTopup } | { ok: false; error: string };

/** The school says it has paid. Nothing is added until the platform owner confirms. */
export function requestTopup(school: School, input: { minutes: unknown; utr: unknown; by: string }, now = new Date()): Result {
  if (school.call_payment_mode !== 'prepaid') return { ok: false, error: 'Your school is not on prepaid minutes.' };
  const settings = platformBilling();
  const minutes = Number(input.minutes);
  if (!settings.packs.includes(minutes)) return { ok: false, error: 'Choose one of the packs.' };
  const utr = cleanUtr(input.utr);
  if (!utr) return { ok: false, error: 'Enter the UPI reference number from your payment app (10 to 30 letters and numbers).' };
  // One payment can only ever buy one pack.
  if (db.getCallTopups().some((t) => t.utr === utr && t.status !== 'rejected')) return { ok: false, error: 'That reference number has already been used.' };
  const topup = db.addCallTopup({
    id: newId(), school_id: school.id, source: 'purchase', status: 'pending', utr,
    list_rate_inr: STANDARD_PRICE_PER_MINUTE_INR,
    ...quote(minutes, pricePerMinuteOf(school), settings.gst),
    requested_by: input.by, requested_at: now.toISOString(),
  });
  return { ok: true, topup };
}

/** The platform owner confirms the money arrived (minutes added, invoice made) or refuses. */
export function decideTopup(schoolId: string, id: string, approve: boolean, note: string, now = new Date()): Result {
  const topup = db.getCallTopups(schoolId).find((t) => t.id === id);
  if (!topup) return { ok: false, error: 'Top-up not found.' };
  if (topup.status !== 'pending') return { ok: false, error: 'This top-up has already been decided.' };
  const decided = { decided_at: now.toISOString(), ...(note.trim() ? { note: note.trim().slice(0, 200) } : {}) };
  if (!approve) return { ok: true, topup: db.updateCallTopup(schoolId, id, { status: 'rejected', ...decided })! };
  const school = db.getSchoolById(schoolId);
  if (!school) return { ok: false, error: 'School not found.' };
  const s = platformBilling();
  return {
    ok: true,
    topup: db.updateCallTopup(schoolId, id, {
      status: 'paid',
      ...decided,
      invoice_no: invoiceNumber(istDate(now), db.getCallTopups().map((t) => t.invoice_no ?? '')),
      seller: { business_name: s.business_name, address: s.address, gstin: s.gstin, sac_code: s.sac_code },
      buyer: { name: school.name, contact: school.primary_contact?.name ?? '', email: school.primary_contact?.email ?? '' },
    })!,
  };
}

/** Minutes the platform owner adds without a payment (a goodwill or opening balance), or takes back. No invoice. */
export function grantMinutes(schoolId: string, minutes: unknown, note: string, by: string, now = new Date()): Result {
  const n = Number(minutes);
  if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 100_000) return { ok: false, error: 'Enter a whole number of minutes.' };
  if (!note.trim()) return { ok: false, error: 'Write why, so the school can see it.' };
  const topup = db.addCallTopup({
    id: newId(), school_id: schoolId, source: 'grant', status: 'paid', minutes: n,
    rate_inr: 0, list_rate_inr: STANDARD_PRICE_PER_MINUTE_INR, subtotal_inr: 0, gst_inr: 0, total_inr: 0,
    note: note.trim().slice(0, 200), requested_by: by, requested_at: now.toISOString(), decided_at: now.toISOString(),
  });
  return { ok: true, topup };
}

export function newestFirst(topups: CallTopup[]): CallTopup[] {
  return [...topups].sort((a, b) => b.requested_at.localeCompare(a.requested_at));
}
