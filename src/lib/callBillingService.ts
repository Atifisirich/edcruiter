/**
 * Keeps each school's ledger of charged AI calls and raises a bill when a
 * billing cycle ends. The ledger is separate from the call records, so a
 * charge stays even if the candidate's data is later deleted. Server only.
 */

import { db } from './db';
import { addDays, linesOf, money, periodsSince, planOf, totalsOf } from './callBilling';
import { cleanUtr, gstSplit } from './callTopups';
import { nextInvoiceNumber, platformBilling, referenceUsed } from './callTopupService';
import { istDate } from './screeningFlow';
import type { CallBill, CallBillingPlan, CallCharge, CallPaymentMode, School } from './types';

const dateOf = (c: CallCharge) => istDate(new Date(c.at));

/** The charges that go on cycle bills: not prepaid ones, and not ones made before billing was set up. */
const postpaid = (schoolId: string) => db.getCallCharges(schoolId).filter((c) => c.pay === 'postpaid');

/** Charges that move the cycle along: bills for earlier calls stand outside it. */
function cycleCharges(schoolId: string) {
  const past = new Set(db.getCallBills(schoolId).filter((b) => b.past).map((b) => b.id));
  return postpaid(schoolId).filter((c) => !c.bill_id || !past.has(c.bill_id));
}

function periodsOf(school: School, now: Date) {
  return periodsSince({
    plan: planOf(school),
    lastBillEnd: db.getCallBills(school.id).filter((b) => !b.past).map((b) => b.period_end).sort().pop(),
    firstChargeOn: cycleCharges(school.id).map(dateOf).sort()[0],
    today: istDate(now),
  });
}

/** What a bill comes to with GST: fixed once invoiced, otherwise under today's setting. */
export function billTotals(bill: CallBill) {
  const { subtotal_inr, gst_inr, total_inr } = bill.invoice ?? gstSplit(bill.amount_inr, platformBilling().gst);
  return { subtotal_inr, gst_inr, total_inr };
}

export const dueInr = (schoolId: string) =>
  money(db.getCallBills(schoolId).filter((b) => b.status === 'due').reduce((n, b) => n + billTotals(b).total_inr, 0));

/** A school with unpaid bills must clear them before it buys more minutes. */
export function owedBeforeTopup(schoolId: string, now: Date = new Date()): { count: number; total_inr: number; checking: boolean } | null {
  closeDueBills(schoolId, now);
  const due = db.getCallBills(schoolId).filter((b) => b.status === 'due');
  if (!due.length) return null;
  return { count: due.length, total_inr: dueInr(schoolId), checking: due.every((b) => !!b.claim) };
}

export const PAY_BILLS_FIRST = 'Please pay your pending bill before buying more minutes.';

/** Gives every bill its invoice as soon as the platform owner's business name is filled in. */
function issueInvoices(schoolId: string, now: Date) {
  const s = platformBilling();
  const school = db.getSchoolById(schoolId);
  if (!school || !s.business_name) return;
  for (const bill of db.getCallBills(schoolId)) {
    if (bill.invoice) continue;
    db.updateCallBill(schoolId, bill.id, {
      invoice: {
        no: nextInvoiceNumber(now),
        issued_at: now.toISOString(),
        ...gstSplit(bill.amount_inr, s.gst),
        seller: { business_name: s.business_name, address: s.address, gstin: s.gstin, sac_code: s.sac_code },
        buyer: { name: school.name, contact: school.primary_contact?.name ?? '', email: school.primary_contact?.email ?? '' },
      },
    });
  }
}

function raiseBill(school: School, due: CallCharge[], period: { start: string; end: string }, now: Date, past = false): CallBill {
  const seq = db.getCallBills(school.id).length + 1;
  const bill: CallBill = {
    id: `bill_${school.id}_${seq}`,
    school_id: school.id,
    number: `${school.code}-AI-${String(seq).padStart(3, '0')}`,
    period_start: period.start,
    period_end: period.end,
    created_at: now.toISOString(),
    lines: linesOf(due),
    ...totalsOf(due),
    status: 'due',
    ...(past ? { past: true } : {}),
  };
  return db.addCallBill(bill, due.map((c) => c.call_id));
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
    if (due.length) raised.push(raiseBill(school, due, period, now));
  }
  issueInvoices(schoolId, now);
  return raised;
}

/** Calls made before billing was set up: free unless the platform owner chooses to bill them. */
const unbilledFree = (schoolId: string) => db.getCallCharges(schoolId).filter((c) => !c.pay && !c.bill_id && c.amount_inr > 0);

export function billPastCalls(schoolId: string, now: Date = new Date()): CallBill | undefined {
  closeDueBills(schoolId, now);
  const school = db.getSchoolById(schoolId);
  const due = unbilledFree(schoolId);
  if (!school || !due.length) return undefined;
  const dates = due.map(dateOf).sort();
  const bill = raiseBill(school, due, { start: dates[0], end: addDays(dates[dates.length - 1], 1) }, now, true);
  issueInvoices(schoolId, now);
  return bill;
}

/** The school says it has paid a bill. It stays due until the platform owner confirms. */
export function claimPayment(schoolId: string, billId: string, input: { utr: unknown; by: string }, now: Date = new Date()):
  { ok: true; bill: CallBill } | { ok: false; error: string } {
  const bill = db.getCallBills(schoolId).find((b) => b.id === billId);
  if (!bill) return { ok: false, error: 'Bill not found.' };
  if (bill.status === 'paid') return { ok: false, error: 'This bill is already paid.' };
  if (bill.claim) return { ok: false, error: 'We already have your payment details for this bill.' };
  const utr = cleanUtr(input.utr);
  if (!utr) return { ok: false, error: 'Enter the UPI reference number from your payment app (10 to 30 letters and numbers).' };
  if (referenceUsed(utr)) return { ok: false, error: 'That reference number has already been used.' };
  return { ok: true, bill: db.updateCallBill(schoolId, billId, { claim: { utr, by: input.by, at: now.toISOString() }, claim_rejected: undefined })! };
}

export function rejectClaim(schoolId: string, billId: string, note: string): CallBill | undefined {
  if (!db.getCallBills(schoolId).some((b) => b.id === billId && b.claim && b.status === 'due')) return undefined;
  return db.updateCallBill(schoolId, billId, { claim: undefined, claim_rejected: note.trim().slice(0, 200) || 'Payment not received' });
}

/** Everything one school's spend dashboard shows. */
export function billingSummary(schoolId: string, now: Date = new Date()) {
  closeDueBills(schoolId, now);
  const school = db.getSchoolById(schoolId)!;
  const charges = db.getCallCharges(schoolId);
  const bills = [...db.getCallBills(schoolId)]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.number.localeCompare(a.number))
    .map((b) => ({ ...b, ...billTotals(b) }));
  const unbilled = postpaid(schoolId).filter((c) => !c.bill_id);
  return {
    payment_mode: school.call_payment_mode ?? null,
    plan: planOf(school),
    today: istDate(now),
    period: periodsOf(school, now).current,
    current: { ...totalsOf(unbilled), lines: linesOf(unbilled) },
    due_inr: dueInr(schoolId),
    unbilled_free: totalsOf(unbilledFree(schoolId)),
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
  const running = cycleCharges(schoolId).length ? periodsOf(school, now).current.start : istDate(now);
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
  const claimed = db.getCallBills(schoolId).find((b) => b.id === billId)?.claim?.utr;
  return db.updateCallBill(schoolId, billId, paid
    ? { status: 'paid', paid_at: now.toISOString(), payment_note: note.trim().slice(0, 200) || (claimed && `Ref ${claimed}`), claim_rejected: undefined }
    : { status: 'due', paid_at: undefined, payment_note: undefined });
}

export function closeAllDueBills(now: Date = new Date()): void {
  for (const school of db.getSchools()) closeDueBills(school.id, now);
}
