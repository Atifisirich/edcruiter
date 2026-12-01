import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { linesOf, parseBillingInput, periodEnd, periodsSince } from './callBilling';
import { stripProtectedSchoolFields } from './schoolStatus';
import type { School, ScreeningCall } from './types';

describe('billing periods', () => {
  const fortnight = { every: 'days' as const, days: 14 };

  it('counts two-week periods from the first charge', () => {
    const p = periodsSince({ plan: fortnight, firstChargeOn: '2026-11-01', today: '2026-11-30' });
    expect(p.closed).toEqual([{ start: '2026-11-01', end: '2026-11-15' }, { start: '2026-11-15', end: '2026-11-29' }]);
    expect(p.current).toEqual({ start: '2026-11-29', end: '2026-12-13' });
  });

  it('closes a period on the day after its last day, not before', () => {
    expect(periodsSince({ plan: fortnight, firstChargeOn: '2026-11-01', today: '2026-11-14' }).closed).toEqual([]);
    expect(periodsSince({ plan: fortnight, firstChargeOn: '2026-11-01', today: '2026-11-15' }).closed).toHaveLength(1);
  });

  it('carries on from the last bill, unless the owner restarts the cycle later', () => {
    expect(periodsSince({ plan: { ...fortnight, start_on: '2026-01-01' }, lastBillEnd: '2026-11-15', today: '2026-11-16' }).current.start).toBe('2026-11-15');
    expect(periodsSince({ plan: { ...fortnight, start_on: '2026-12-01' }, lastBillEnd: '2026-11-15', today: '2026-11-16' }).current).toEqual({ start: '2026-12-01', end: '2026-12-15' });
  });

  it('ends a monthly period on the first of the next month', () => {
    expect(periodEnd('2026-12-10', { every: 'month', days: 30 })).toBe('2027-01-01');
    expect(periodEnd('2026-02-01', { every: 'month', days: 30 })).toBe('2026-03-01');
  });
});

describe('billing input', () => {
  it('accepts a price and a cycle', () => {
    expect(parseBillingInput({ price_per_min_inr: '8.5', every: 'days', days: 10 })).toEqual({ ok: true, mode: 'postpaid', price: 8.5, plan: { every: 'days', days: 10 } });
  });

  it('refuses a missing price, a bad cycle and a date that does not exist', () => {
    expect(parseBillingInput({ price_per_min_inr: '', every: 'days', days: 14 }).ok).toBe(false);
    expect(parseBillingInput({ price_per_min_inr: -1, every: 'days', days: 14 }).ok).toBe(false);
    expect(parseBillingInput({ price_per_min_inr: 9, every: 'days', days: 0 }).ok).toBe(false);
    expect(parseBillingInput({ price_per_min_inr: 9, every: 'days', days: 14, start_on: '2026-02-30' }).ok).toBe(false);
  });

  it('is the platform owner’s to set, not the school’s', () => {
    const update = { call_billing: { every: 'days', days: 365 }, name: 'x' };
    expect(stripProtectedSchoolFields(update, false)).toEqual({ name: 'x' });
  });

  it('shows one line for each rate that applied', () => {
    const c = (rate: number, minutes: number) => ({ call_id: `${rate}-${minutes}`, school_id: 's', candidate_id: 'c', at: '', duration_sec: 0, minutes, rate_inr: rate, amount_inr: rate * minutes });
    expect(linesOf([c(9, 3), c(12, 1), c(9, 2)])).toEqual([
      { rate_inr: 9, calls: 2, minutes: 5, amount_inr: 45 },
      { rate_inr: 12, calls: 1, minutes: 1, amount_inr: 12 },
    ]);
  });
});

describe('raising bills', () => {
  const cwd = process.cwd();
  let dir: string;
  let db: typeof import('./db').db;
  let service: typeof import('./callBillingService');
  const at = (date: string) => new Date(`${date}T12:00:00+05:30`);
  const call = (id: string, date: string, duration_sec: number, price_inr: number, extra: Partial<ScreeningCall> = {}) => db.addScreeningCall({
    id, school_id: 's_bill', candidate_id: `cand_${id}`, mode: 'live', status: 'completed', questions: [], requested_by: 't', trigger: 'manual',
    started_at: at(date).toISOString(), duration_sec, price_inr, ...extra,
  } as ScreeningCall);

  beforeAll(async () => {
    // The database writes under the working directory: use a throwaway one.
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    service = await import('./callBillingService');
    db.createSchool({ id: 's_bill', name: 'Test School', code: 'TST', call_payment_mode: 'postpaid' } as School);
  });

  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a write may still be finishing */ }
  });

  it('bills a finished cycle once, charging only answered real calls', () => {
    call('a', '2026-11-01', 125, 27);
    call('b', '2026-11-10', 60, 9);
    call('demo', '2026-11-03', 90, 0, { mode: 'demo' });
    call('missed', '2026-11-04', 0, 0, { status: 'no_answer' });
    call('c', '2026-11-20', 30, 9);

    const raised = service.closeDueBills('s_bill', at('2026-11-20'));
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ number: 'TST-AI-001', period_start: '2026-11-01', period_end: '2026-11-15', calls: 2, minutes: 4, amount_inr: 36, status: 'due' });
    expect(service.closeDueBills('s_bill', at('2026-11-20'))).toEqual([]);
    expect(service.billingSummary('s_bill', at('2026-11-20')).current).toMatchObject({ calls: 1, amount_inr: 9 });
  });

  it('puts a result that arrived late on the next bill and leaves the old one alone', () => {
    call('late', '2026-11-12', 61, 18);
    const [next] = service.closeDueBills('s_bill', at('2026-11-29'));
    expect(next).toMatchObject({ number: 'TST-AI-002', period_start: '2026-11-15', calls: 2, amount_inr: 27 });
    expect(db.getCallBills('s_bill')[0].amount_inr).toBe(36);
  });

  it('keeps a charge after the candidate is deleted', () => {
    call('gone', '2026-12-01', 50, 9);
    db.createCandidates([{ id: 'cand_gone', school_id: 's_bill', name: 'Gone' } as never]);
    db.deleteCandidate('s_bill', 'cand_gone');
    const summary = service.billingSummary('s_bill', at('2026-12-02'));
    expect(summary.current.amount_inr).toBe(9);
    expect(summary.charges.find((c) => c.call_id === 'gone')?.candidate_name).toBe('Removed candidate');
  });

  it('keeps old bills and the rate already charged when the price and cycle change', () => {
    service.setBilling('s_bill', 20, { every: 'days', days: 7 }, 'postpaid', at('2026-12-02'));
    const summary = service.billingSummary('s_bill', at('2026-12-02'));
    expect(summary.bills.map((b) => b.amount_inr)).toEqual([27, 36]);
    expect(summary.period).toEqual({ start: '2026-11-29', end: '2026-12-06' });
    expect(summary.current.lines).toEqual([{ rate_inr: 9, calls: 1, minutes: 1, amount_inr: 9 }]);
  });

  it('marks a bill paid and takes it off what is owed', () => {
    const [bill] = db.getCallBills('s_bill');
    service.markBill('s_bill', bill.id, true, 'UPI 123', at('2026-12-02'));
    // ₹27 still owed, plus 18% GST.
    expect(service.billingSummary('s_bill', at('2026-12-02')).due_inr).toBe(31.86);
  });
});
