/**
 * Billing for AI phone calls. The platform owner sets each school's price per
 * minute and how often it is billed. Every started minute of an answered call
 * is charged at the rate in force when the call ended, and at the end of each
 * cycle the charges become a bill that never changes afterwards.
 *
 * Dates are India calendar dates (YYYY-MM-DD). A period runs from its start up
 * to, but not including, its end. Pure rules only; callBillingService.ts reads
 * and writes the database.
 */

import type { CallBillingPlan, CallCharge, CallBillLine, CallPaymentMode } from './types';

export const DEFAULT_PLAN: CallBillingPlan = { every: 'days', days: 14 };
export const MAX_CYCLE_DAYS = 365;

export function planOf(school: { call_billing?: CallBillingPlan } | null | undefined): CallBillingPlan {
  return school?.call_billing ?? DEFAULT_PLAN;
}

export function planLabel(plan: CallBillingPlan): string {
  if (plan.every === 'month') return 'every calendar month';
  if (plan.days === 7) return 'every week';
  if (plan.days === 14) return 'every 2 weeks';
  return plan.days === 1 ? 'every day' : `every ${plan.days} days`;
}

const DAY_MS = 86_400_000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function isDate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && addDays(v, 0) === v;
}

export function periodEnd(start: string, plan: CallBillingPlan): string {
  if (plan.every === 'days') return addDays(start, plan.days);
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

/**
 * The periods that are over and the one that is running. Counting starts where
 * the last bill ended, so changing the cycle never rewrites an old bill.
 */
export function periodsSince(input: { plan: CallBillingPlan; lastBillEnd?: string; firstChargeOn?: string; today: string }): {
  closed: { start: string; end: string }[];
  current: { start: string; end: string };
} {
  const { plan, lastBillEnd, firstChargeOn, today } = input;
  let start = lastBillEnd ?? plan.start_on ?? firstChargeOn ?? today;
  if (plan.start_on && plan.start_on > start) start = plan.start_on;
  const closed: { start: string; end: string }[] = [];
  let end = periodEnd(start, plan);
  while (end <= today) {
    closed.push({ start, end });
    start = end;
    end = periodEnd(start, plan);
  }
  return { closed, current: { start, end } };
}

export const money = (n: number) => Math.round(n * 100) / 100;

export function formatInr(n: number): string {
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function totalsOf(charges: Pick<CallCharge, 'minutes' | 'amount_inr'>[]) {
  return {
    calls: charges.length,
    minutes: charges.reduce((n, c) => n + c.minutes, 0),
    amount_inr: money(charges.reduce((n, c) => n + c.amount_inr, 0)),
  };
}

/** "42 min × ₹9 = ₹378": one line for each rate that applied. */
export function linesOf(charges: CallCharge[]): CallBillLine[] {
  const byRate = new Map<number, CallCharge[]>();
  for (const c of charges) byRate.set(c.rate_inr, [...(byRate.get(c.rate_inr) ?? []), c]);
  return [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate_inr, list]) => ({ rate_inr, ...totalsOf(list) }));
}

/** Checks the price and cycle the platform owner typed. */
export function parseBillingInput(input: unknown): { ok: true; price: number; plan: CallBillingPlan; mode: CallPaymentMode } | { ok: false; error: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const price = Number(raw.price_per_min_inr);
  if (raw.price_per_min_inr === '' || raw.price_per_min_inr == null || !Number.isFinite(price) || price < 0 || price > 1000) {
    return { ok: false, error: 'Enter a price per minute between ₹0 and ₹1000.' };
  }
  const mode: CallPaymentMode = raw.mode === 'prepaid' ? 'prepaid' : 'postpaid';
  if (mode === 'prepaid' && price <= 0) return { ok: false, error: 'Prepaid minutes need a price above ₹0.' };
  const every = raw.every === 'month' ? 'month' as const : 'days' as const;
  const days = every === 'month' ? 30 : Number(raw.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_CYCLE_DAYS) {
    return { ok: false, error: `A billing cycle is 1 to ${MAX_CYCLE_DAYS} days.` };
  }
  if (raw.start_on && !isDate(raw.start_on)) return { ok: false, error: 'Choose a valid start date.' };
  return { ok: true, mode, price: money(price), plan: { every, days, ...(raw.start_on ? { start_on: raw.start_on as string } : {}) } };
}
