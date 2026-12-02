import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { School, ScreeningCall } from './types';

// A stand-in for Razorpay: orders it was asked for, and payments we make up.
const payments = new Map<string, Record<string, unknown>>();
let orders = 0;
const fakeFetch = vi.fn(async (url: string, init?: RequestInit) => {
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  if (url.endsWith('/orders')) return reply({ id: `order_${++orders}` });
  const capture = url.match(/payments\/([^/]+)\/capture$/);
  if (capture && init?.method === 'POST') payments.get(capture[1])!.status = 'captured';
  return reply(payments.get((capture ?? url.match(/payments\/([^/]+)$/))![1]));
});

const pay = (id: string, orderId: string, amount: number, status = 'captured') =>
  payments.set(id, { id, order_id: orderId, amount, currency: 'INR', status });

describe('online payments', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let svc: typeof import('./onlinePaymentService');
  let rzp: typeof import('./razorpay');
  const school = () => db.getSchoolById('s_on')!;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'online-'));
    process.chdir(dir);
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_unit');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'unit-secret');
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'unit-hook');
    vi.stubGlobal('fetch', fakeFetch);
    vi.resetModules();
    ({ db } = await import('./db'));
    svc = await import('./onlinePaymentService');
    rzp = await import('./razorpay');
    db.createSchool({ id: 's_on', name: 'Online School', code: 'ONL', screening_call_price_per_min_inr: 4, call_payment_mode: 'prepaid', primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
  });
  afterAll(() => {
    process.chdir(cwd);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('is off until invoice details are saved', async () => {
    expect(svc.onlinePayments()).toBeNull();
    expect((await svc.startOnlinePayment(school(), { kind: 'topup', minutes: 500 }, 'A')).ok).toBe(false);
    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gstin: '36ABCDE1234F1Z5', gst: 'added', upi_id: '', packs: [500, 1000] });
    expect(svc.onlinePayments()).toEqual({ test: true });
  });

  it('refuses test keys on the live site', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(rzp.razorpayEnv()).toBeNull();
    vi.stubEnv('NODE_ENV', 'test');
    expect(rzp.razorpayEnv()).not.toBeNull();
  });

  it('checks both signatures', () => {
    const sign = (secret: string, text: string) => crypto.createHmac('sha256', secret).update(text).digest('hex');
    expect(rzp.checkoutSignatureValid('order_x', 'pay_x', sign('unit-secret', 'order_x|pay_x'))).toBe(true);
    expect(rzp.checkoutSignatureValid('order_x', 'pay_y', sign('unit-secret', 'order_x|pay_x'))).toBe(false);
    expect(rzp.webhookSignatureValid('{"a":1}', sign('unit-hook', '{"a":1}'))).toBe(true);
    expect(rzp.webhookSignatureValid('{"a":2}', sign('unit-hook', '{"a":1}'))).toBe(false);
    expect(rzp.webhookSignatureValid('{"a":1}', '')).toBe(false);
  });

  it('adds minutes once, only for the right captured amount', async () => {
    const started = await svc.startOnlinePayment(school(), { kind: 'topup', minutes: 500 }, 'A');
    if (!started.ok) throw new Error(started.error);
    expect(started.order.amount_paise).toBe(236000);
    const id = started.order.id;
    const { minutesLeft } = await import('./callTopupService');

    pay('pay_short', id, 100);
    expect((await svc.settleOnlinePayment(id, 'pay_short')).ok).toBe(false);
    pay('pay_failed', id, 236000, 'failed');
    expect((await svc.settleOnlinePayment(id, 'pay_failed')).ok).toBe(false);
    expect(minutesLeft('s_on')).toBe(0);

    pay('pay_one', id, 236000, 'authorized');
    // The browser and the webhook arriving together.
    const both = await Promise.all([svc.settleOnlinePayment(id, 'pay_one'), svc.settleOnlinePayment(id, 'pay_one')]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(minutesLeft('s_on')).toBe(500);
    const [topup] = db.getCallTopups('s_on');
    expect(topup).toMatchObject({ status: 'paid', online: true, utr: 'pay_one', total_inr: 2360 });
    expect(topup.invoice_no).toMatch(/\/0001$/);
    expect(svc.paymentsToRefund()).toEqual([]);

    pay('pay_two', id, 236000);
    await svc.settleOnlinePayment(id, 'pay_two');
    expect(minutesLeft('s_on')).toBe(500);
    expect(svc.paymentsToRefund()).toMatchObject([{ payment_id: 'pay_two', amount_inr: 2360 }]);
  });

  it('marks a bill paid', async () => {
    db.addScreeningCall({ id: 'c1', school_id: 's_on', candidate_id: 'c', mode: 'live', status: 'completed', questions: [], requested_by: 't', trigger: 'manual', started_at: new Date().toISOString(), duration_sec: 600, price_inr: 40 } as ScreeningCall);
    const billing = await import('./callBillingService');
    db.updateSchool('s_on', { call_payment_mode: undefined });
    db.syncCallCharges('s_on');
    // The call above was synced as free, so it can be billed as an earlier call.
    for (const c of db.getCallCharges('s_on')) delete c.pay;
    const bill = billing.billPastCalls('s_on')!;
    const started = await svc.startOnlinePayment(school(), { kind: 'bill', bill_id: bill.id }, 'A');
    if (!started.ok) throw new Error(started.error);
    expect(started.order.amount_paise).toBe(4720);
    pay('pay_bill', started.order.id, 4720);
    expect((await svc.settleOnlinePayment(started.order.id, 'pay_bill')).ok).toBe(true);
    expect(db.getCallBills('s_on')[0]).toMatchObject({ status: 'paid', payment_note: 'Paid online through Razorpay, reference pay_bill' });
    expect((await svc.startOnlinePayment(school(), { kind: 'bill', bill_id: bill.id }, 'A')).ok).toBe(false);
  });

  it('makes a school clear its unpaid bills before it buys minutes', async () => {
    db.createSchool({ id: 's_owe', name: 'Owing School', code: 'OWE', screening_call_price_per_min_inr: 4, primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
    db.addScreeningCall({ id: 'owe1', school_id: 's_owe', candidate_id: 'c', mode: 'live', status: 'completed', questions: [], requested_by: 't', trigger: 'manual', started_at: new Date().toISOString(), duration_sec: 120, price_inr: 8 } as ScreeningCall);
    const billing = await import('./callBillingService');
    db.syncCallCharges('s_owe');
    const bill = billing.billPastCalls('s_owe')!;
    db.updateSchool('s_owe', { call_payment_mode: 'prepaid' });
    const owing = () => db.getSchoolById('s_owe')!;

    expect(billing.owedBeforeTopup('s_owe')).toMatchObject({ count: 1, total_inr: 9.44, checking: false });
    expect(await svc.startOnlinePayment(owing(), { kind: 'topup', minutes: 500 }, 'A')).toEqual({ ok: false, error: billing.PAY_BILLS_FIRST });
    // Telling us it was paid does not unlock packs; the platform owner has to confirm it.
    expect(billing.claimPayment('s_owe', bill.id, { utr: 'ABCDEF1234567', by: 'A' }).ok).toBe(true);
    expect(billing.owedBeforeTopup('s_owe')?.checking).toBe(true);
    expect((await svc.startOnlinePayment(owing(), { kind: 'topup', minutes: 500 }, 'A')).ok).toBe(false);

    billing.markBill('s_owe', bill.id, true, '');
    expect(billing.owedBeforeTopup('s_owe')).toBeNull();
    expect((await svc.startOnlinePayment(owing(), { kind: 'topup', minutes: 500 }, 'A')).ok).toBe(true);
  });
});
