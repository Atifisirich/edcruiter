import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { School, ScreeningCall } from './types';

const sent: string[] = [];
vi.mock('./emailClient', () => ({
  sendEmail: async ({ to }: { to: string }) => { sent.push(to); return { ok: true }; },
}));

describe('billing earlier calls, paying a bill and reminders', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let svc: typeof import('./callBillingService');
  let rem: typeof import('./callReminderService');
  const now = new Date('2026-12-01T10:00:00Z');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billpay-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    svc = await import('./callBillingService');
    rem = await import('./callReminderService');
    db.createSchool({ id: 's_bp', name: 'Pay School', code: 'PAY', screening_call_price_per_min_inr: 4, primary_contact: { name: 'A', email: 'A@x.in', phone: '' } } as School);
    for (const [id, at, sec] of [['c1', '2026-11-20T06:00:00Z', 90], ['c2', '2026-12-01T06:00:00Z', 60]] as const) {
      db.addScreeningCall({
        id, school_id: 's_bp', candidate_id: 'c', mode: 'live', status: 'completed', questions: [], requested_by: 't', trigger: 'manual',
        started_at: at, duration_sec: sec, price_inr: Math.ceil(sec / 60) * 4,
      } as ScreeningCall);
    }
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('owes nothing for earlier calls until the owner bills them', async () => {
    const before = svc.billingSummary('s_bp', now);
    expect(before.due_inr).toBe(0);
    expect(before.unbilled_free).toMatchObject({ calls: 2, minutes: 3, amount_inr: 12 });
    expect((await rem.sendReminder('s_bp', '', 'owner', now)).ok).toBe(false);

    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gstin: '36ABCDE1234F1Z5', gst: 'added', upi_id: 'edc@upi', packs: [500] });
    const bill = svc.billPastCalls('s_bp', now)!;
    expect(bill).toMatchObject({ past: true, amount_inr: 12, period_start: '2026-11-20', period_end: '2026-12-02' });
    expect(svc.billPastCalls('s_bp', now)).toBeUndefined();
    const after = svc.billingSummary('s_bp', now);
    expect(after.due_inr).toBe(14.16);
    expect(after.bills[0].invoice?.no).toBe('EDC/26-27/0001');
    expect(after.unbilled_free.calls).toBe(0);
    // A bill for earlier calls does not push the billing cycle into the future.
    expect(after.period.start).toBe('2026-12-01');
  });

  it('keeps the invoice as issued and makes a PDF for it', async () => {
    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gst: 'none', upi_id: 'edc@upi', packs: [500] });
    const [bill] = svc.billingSummary('s_bp', now).bills;
    expect(bill.total_inr).toBe(14.16);
    const { billInvoicePdf } = await import('./invoicePdf');
    const { platformBilling } = await import('./callTopupService');
    expect(Buffer.from((await billInvoicePdf(bill, platformBilling())).slice(0, 5)).toString()).toBe('%PDF-');
  });

  it('reminds the school, takes its reference and closes the reminder once paid', async () => {
    expect(await rem.sendReminder('s_bp', 'Please pay this week.', 'owner', now)).toEqual({ ok: true, emailed: 1 });
    expect(sent).toEqual(['a@x.in']);
    expect(rem.reminderFor('s_bp')).toMatchObject({ due_inr: 14.16, message: 'Please pay this week.' });

    const [bill] = svc.billingSummary('s_bp', now).bills;
    expect(svc.claimPayment('s_bp', bill.id, { utr: 'short', by: 'A' }, now).ok).toBe(false);
    expect(svc.claimPayment('s_bp', bill.id, { utr: '432109876543', by: 'A' }, now).ok).toBe(true);
    expect(svc.claimPayment('s_bp', bill.id, { utr: '432109876544', by: 'A' }, now).ok).toBe(false);
    expect(svc.rejectClaim('s_bp', bill.id, 'Not seen')).toMatchObject({ status: 'due', claim_rejected: 'Not seen' });

    expect(svc.claimPayment('s_bp', bill.id, { utr: '432109876543', by: 'A' }, now).ok).toBe(true);
    expect(svc.markBill('s_bp', bill.id, true, '', now)).toMatchObject({ status: 'paid', payment_note: 'Ref 432109876543' });
    expect(rem.reminderFor('s_bp')).toBeNull();
  });
});
