/**
 * Keeps each school's ledger of charged AI calls and raises a bill when a
 * billing cycle ends. The ledger is separate from the call records, so a
 * charge stays even if the candidate's data is later deleted. Server only.
 */

import { db } from './db';
import { linesOf, money, periodsSince, planOf, totalsOf } from './callBilling';
import { istDate } from './screeningFlow';
import type { CallBill, CallBillingPlan, CallCharge, CallPaymentMode, School } from './types';

const dateOf = (c: CallCharge) => istDate(new Date(c.at));

/** The charges that go on cycle bills: not prepaid ones, and not ones made before billing was set up. */
const postpaid = (schoolId: string) => db.getCallCharges(schoolId).filter((c) => c.pay === 'postpaid');

function periodsOf(school: School, now: Date) {
  return periodsSince({
    plan: planOf(school),
    lastBillEnd: db.getCallBills(school.id).map((b) => b.period_end).sort().pop(),
    firstChargeOn: postpaid(school.id).map(dateOf).sort()[0],
    today: istDate(now),
  });
}

/**
 * Raises the bills for every cycle that has ended. A call whose result arrived
 * after its cycle was billed goes on the next bill. A cycle with nothing to
 * charge gets no bill.
 */
export function closeDueBills(schoolId: string, now: Date = new Date()): CallBill[] {
  const school = db.getSchoolById(schoolId);
  if (!school) return [];
  db.syncCallCharges(schoolId);
  const raised: CallBill[] = [];
  for (const period of periodsOf(school, now).closed) {
    const due = postpaid(schoolId).filter((c) => !c.bill_id && dateOf(c) < period.end);
    if (!due.length) continue;
    const seq = db.getCallBills(schoolId).length + 1;
    const bill: CallBill = {
      id: `bill_${schoolId}_${seq}`,
      school_id: schoolId,
      number: `${school.code}-AI-${String(seq).padStart(3, '0')}`,
      period_start: period.start,
      period_end: period.end,
      created_at: now.toISOString(),
      lines: linesOf(due),
      ...totalsOf(due),
      status: 'due',
    };
    db.addCallBill(bill, due.map((c) => c.call_id));
    raised.push(bill);
  }
  return raised;
}

/** Everything one school's spend dashboard shows. */
export function billingSummary(schoolId: string, now: Date = new Date()) {
  closeDueBills(schoolId, now);
  const school = db.getSchoolById(schoolId)!;
  const charges = db.getCallCharges(schoolId);
  const bills = [...db.getCallBills(schoolId)].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.number.localeCompare(a.number));
  const unbilled = postpaid(schoolId).filter((c) => !c.bill_id);
  return {
    payment_mode: school.call_payment_mode ?? null,
    plan: planOf(school),
    today: istDate(now),
    period: periodsOf(school, now).current,
    current: { ...totalsOf(unbilled), lines: linesOf(unbilled) },
    due_inr: money(bills.filter((b) => b.status === 'due').reduce((n, b) => n + b.amount_inr, 0)),
    bills,
    charges: [...charges]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((c) => ({ ...c, date: dateOf(c), candidate_name: db.getCandidateById(schoolId, c.candidate_id)?.name ?? 'Removed candidate' })),
  };
}

/**
 * Saves the price and cycle the platform owner chose. Cycles already over are
 * billed under the old one first; the new one applies from the running cycle
 * on, unless a start date is given.
 */
export function setBilling(schoolId: string, price: number, plan: CallBillingPlan, mode: CallPaymentMode = 'postpaid', now: Date = new Date()): School | undefined {
  closeDueBills(schoolId, now);
  const school = db.getSchoolById(schoolId);
  if (!school) return undefined;
  const running = postpaid(schoolId).length ? periodsOf(school, now).current.start : istDate(now);
  const updated = db.updateSchool(schoolId, {
    screening_call_price_per_min_inr: price,
    call_payment_mode: mode,
    call_billing: { ...plan, start_on: plan.start_on || running },
  });
  // A shorter cycle can mean the running one is already over.
  closeDueBills(schoolId, now);
  return updated;
}

export function markBill(schoolId: string, billId: string, paid: boolean, note: string, now: Date = new Date()): CallBill | undefined {
  return db.updateCallBill(schoolId, billId, paid
    ? { status: 'paid', paid_at: now.toISOString(), payment_note: note.trim().slice(0, 200) || undefined }
    : { status: 'due', paid_at: undefined, payment_note: undefined });
}

export function closeAllDueBills(now: Date = new Date()): void {
  for (const school of db.getSchools()) closeDueBills(school.id, now);
}
