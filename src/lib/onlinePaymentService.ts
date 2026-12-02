/**
 * Paying for a minute pack or a bill through Razorpay. The price is always
 * worked out here, and nothing is credited until Razorpay itself says the
 * money for that order was captured. Server only.
 */

import crypto from 'crypto';
import { db } from './db';
import { money } from './callBilling';
import { billTotals, closeDueBills, markBill, owedBeforeTopup, PAY_BILLS_FIRST } from './callBillingService';
import { decideTopup, platformBilling } from './callTopupService';
import { quote } from './callTopups';
import { captureRazorpayPayment, createRazorpayOrder, fetchRazorpayPayment, razorpayEnv } from './razorpay';
import { pricePerMinuteOf, STANDARD_PRICE_PER_MINUTE_INR } from './screeningCall';
import type { OnlineOrder, School } from './types';

/**
 * Online payment is offered only with keys AND saved invoice details: a paid
 * invoice never changes, so it must not be made with an empty seller.
 */
export function onlinePayments(): { test: boolean } | null {
  const env = razorpayEnv();
  return env && platformBilling().business_name ? { test: env.test } : null;
}

type Fail = { ok: false; error: string };
export type PayFor = { kind: 'topup'; minutes: unknown } | { kind: 'bill'; bill_id: unknown };

export async function startOnlinePayment(school: School, input: PayFor, by: string, now: Date = new Date()):
  Promise<{ ok: true; order: OnlineOrder; description: string } | Fail> {
  if (!onlinePayments()) return { ok: false, error: 'Online payment is not set up yet.' };
  let what: Pick<OnlineOrder, 'kind' | 'quote' | 'bill_id'>;
  let total: number;
  let description: string;

  if (input.kind === 'topup') {
    if (school.call_payment_mode !== 'prepaid') return { ok: false, error: 'Your school is not on prepaid minutes.' };
    if (owedBeforeTopup(school.id, now)) return { ok: false, error: PAY_BILLS_FIRST };
    const settings = platformBilling();
    const minutes = Number(input.minutes);
    if (!settings.packs.includes(minutes)) return { ok: false, error: 'Choose one of the packs.' };
    const priced = quote(minutes, pricePerMinuteOf(school), settings.gst);
    what = { kind: 'topup', quote: priced };
    total = priced.total_inr;
    description = `${minutes} AI calling minutes`;
  } else {
    closeDueBills(school.id, now);
    const bill = db.getCallBills(school.id).find((b) => b.id === input.bill_id);
    if (!bill) return { ok: false, error: 'Bill not found.' };
    if (bill.status === 'paid') return { ok: false, error: 'This bill is already paid.' };
    if (bill.claim) return { ok: false, error: 'You have already sent a payment for this bill. We are checking it.' };
    what = { kind: 'bill', bill_id: bill.id };
    total = billTotals(bill).total_inr;
    description = `AI calling bill ${bill.invoice?.no ?? bill.number}`;
  }

  const amount_paise = Math.round(total * 100);
  if (amount_paise < 100) return { ok: false, error: 'This amount is too small to pay online.' };
  const receipt = `ec_${now.getTime().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
  const created = await createRazorpayOrder(amount_paise, receipt, { school: school.code, for: description, app: 'edcruiter' });
  const order = db.addOnlineOrder({
    id: created.id, school_id: school.id, amount_paise, status: 'created', requested_by: by, created_at: now.toISOString(), ...what,
  });
  return { ok: true, order, description };
}

export type Settled = { ok: true; order: OnlineOrder } | Fail & { pending?: boolean };

/**
 * Credits an order once. Both the browser and Razorpay's webhook call this, in
 * either order and possibly twice; the check and the writes after the last
 * await run without interruption, so only the first one counts.
 */
export async function settleOnlinePayment(orderId: string, paymentId: string, now: Date = new Date()): Promise<Settled> {
  const known = db.getOnlineOrder(orderId);
  if (!known) return { ok: false, error: 'Payment order not found.' };

  let payment = await fetchRazorpayPayment(paymentId);
  if (payment.order_id !== orderId || payment.amount !== known.amount_paise || payment.currency !== 'INR') {
    return { ok: false, error: 'This payment does not match the order.' };
  }
  if (payment.status === 'authorized') {
    // Someone else may capture it first; the fetch after says what happened.
    await captureRazorpayPayment(paymentId, known.amount_paise).catch(() => null);
    payment = await fetchRazorpayPayment(paymentId);
  }
  if (payment.status !== 'captured') return { ok: false, pending: true, error: 'The payment is not complete yet.' };

  const order = db.getOnlineOrder(orderId)!;
  if (order.status === 'paid') {
    // A second payment on a settled order is money to give back.
    if (order.payment_id !== paymentId && !order.extra_payment_ids?.includes(paymentId)) {
      return { ok: true, order: db.updateOnlineOrder(orderId, { extra_payment_ids: [...(order.extra_payment_ids ?? []), paymentId] })! };
    }
    return { ok: true, order };
  }

  const paid = { status: 'paid' as const, payment_id: paymentId, paid_at: now.toISOString() };
  if (order.kind === 'topup') {
    const q = order.quote!;
    const topup = db.addCallTopup({
      id: `top_${order.id}`, school_id: order.school_id, source: 'purchase', status: 'pending', online: true, utr: paymentId,
      list_rate_inr: STANDARD_PRICE_PER_MINUTE_INR, ...q,
      requested_by: order.requested_by, requested_at: order.created_at,
    });
    const done = decideTopup(order.school_id, topup.id, true, '', now);
    if (!done.ok) return done;
    return { ok: true, order: db.updateOnlineOrder(orderId, paid)! };
  }

  const bill = db.getCallBills(order.school_id).find((b) => b.id === order.bill_id);
  if (!bill || bill.status === 'paid' || Math.round(billTotals(bill).total_inr * 100) !== order.amount_paise) {
    return { ok: true, order: db.updateOnlineOrder(orderId, { ...paid, extra_payment_ids: [paymentId] })! };
  }
  markBill(order.school_id, bill.id, true, `Paid online through Razorpay, reference ${paymentId}`, now);
  return { ok: true, order: db.updateOnlineOrder(orderId, paid)! };
}

/** Money received that paid for nothing, for the platform owner to refund. */
export function paymentsToRefund() {
  return db.getOnlineOrders().flatMap((o) => (o.extra_payment_ids ?? []).map((payment_id) => ({
    payment_id, school_id: o.school_id, amount_inr: money(o.amount_paise / 100), paid_at: o.paid_at ?? o.created_at,
  })));
}
