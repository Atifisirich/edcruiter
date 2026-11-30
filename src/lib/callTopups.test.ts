import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { cleanUtr, invoiceNumber, parsePlatformBilling, quote } from './callTopups';
import type { School, ScreeningCall } from './types';

describe('pack prices', () => {
  it('works out GST added on top, included, or not at all', () => {
    expect(quote(500, 4, 'none')).toMatchObject({ subtotal_inr: 2000, gst_inr: 0, total_inr: 2000 });
    expect(quote(500, 4, 'added')).toMatchObject({ subtotal_inr: 2000, gst_inr: 360, total_inr: 2360 });
    expect(quote(500, 4, 'included')).toMatchObject({ subtotal_inr: 1694.92, gst_inr: 305.08, total_inr: 2000 });
  });

  it('numbers invoices through the April to March year', () => {
    expect(invoiceNumber('2026-11-30', [])).toBe('EDC/26-27/0001');
    expect(invoiceNumber('2027-03-31', ['EDC/26-27/0007', ''])).toBe('EDC/26-27/0008');
    expect(invoiceNumber('2027-04-01', ['EDC/26-27/0007'])).toBe('EDC/27-28/0001');
  });

  it('checks references and payment settings', () => {
    expect(cleanUtr(' 4321 0987 6543 ')).toBe('432109876543');
    expect(cleanUtr('paid')).toBeNull();
    expect(parsePlatformBilling({ packs: [500], gst: 'added' }).ok).toBe(false);
    expect(parsePlatformBilling({ packs: [500], qr_image: 'javascript:alert(1)' }).ok).toBe(false);
    expect(parsePlatformBilling({ packs: [1000, 500, 500], upi_id: 'edc@upi' })).toMatchObject({ ok: true, settings: { packs: [500, 1000], gst: 'none' } });
  });
});

describe('prepaid minutes', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let svc: typeof import('./callTopupService');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'topup-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    svc = await import('./callTopupService');
    db.createSchool({ id: 's_pre', name: 'Prepaid School', code: 'PRE', screening_call_price_per_min_inr: 4, primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  const call = (id: string, sec: number) => db.addScreeningCall({
    id, school_id: 's_pre', candidate_id: 'c', mode: 'live', status: 'completed', questions: [], requested_by: 't', trigger: 'manual',
    started_at: new Date().toISOString(), duration_sec: sec, price_inr: Math.ceil(sec / 60) * 4,
  } as ScreeningCall);

  it('never blocks or deducts before the school is on prepaid', async () => {
    call('before', 300);
    expect(svc.outOfMinutes('s_pre')).toBe(false);
    const { setBilling } = await import('./callBillingService');
    setBilling('s_pre', 4, { every: 'days', days: 14 }, 'prepaid');
    expect(svc.minutesLeft('s_pre')).toBe(0);
    expect(svc.outOfMinutes('s_pre')).toBe(true);
  });

  it('adds minutes only once the owner confirms, then deducts each call', async () => {
    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gst: 'none', upi_id: 'edc@upi', packs: [500, 1000] });
    const school = db.getSchoolById('s_pre')!;
    expect(svc.requestTopup(school, { minutes: 700, utr: '432109876543', by: 'A' }).ok).toBe(false);
    const asked = svc.requestTopup(school, { minutes: 500, utr: '432109876543', by: 'A' });
    if (!asked.ok) throw new Error(asked.error);
    expect(asked.topup).toMatchObject({ total_inr: 2000, rate_inr: 4, list_rate_inr: 8, status: 'pending' });
    expect(svc.requestTopup(school, { minutes: 500, utr: '432109876543', by: 'A' }).ok).toBe(false);
    expect(svc.minutesLeft('s_pre')).toBe(0);

    const paid = svc.decideTopup('s_pre', asked.topup.id, true, '');
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.topup.invoice_no).toMatch(/^EDC\/\d\d-\d\d\/0001$/);
    expect(svc.decideTopup('s_pre', asked.topup.id, true, '').ok).toBe(false);
    call('after', 125);
    expect(svc.minutesLeft('s_pre')).toBe(497);

    const { invoicePdf } = await import('./invoicePdf');
    const pdf = await invoicePdf(paid.topup);
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
  });

  it('lets the owner add or take back minutes, with a reason', () => {
    expect(svc.grantMinutes('s_pre', 100, '', 'owner').ok).toBe(false);
    expect(svc.grantMinutes('s_pre', -7, 'Earlier calls', 'owner').ok).toBe(true);
    expect(svc.minutesLeft('s_pre')).toBe(490);
  });
});
