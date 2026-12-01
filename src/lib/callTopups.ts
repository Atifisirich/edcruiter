/**
 * Prepaid AI calling minutes: a school buys a pack, pays by UPI, and the
 * platform owner confirms the money arrived before the minutes are added.
 * The standard price is shown to every school; each school pays its own rate.
 * Pure rules only; callTopupService.ts reads and writes the database.
 */

import { money } from './callBilling';
import { COMPANY } from './company';
import type { PlatformBilling } from './types';

export const DEFAULT_PACKS = [500, 1000, 2000, 5000];
export const GST_PERCENT = 18;
const MAX_QR_CHARS = 700_000;

export const EMPTY_PLATFORM_BILLING: PlatformBilling = { business_name: '', address: '', gstin: COMPANY.gstin, gst: 'added', upi_id: '', packs: DEFAULT_PACKS };

export interface Quote {
  minutes: number;
  rate_inr: number;
  subtotal_inr: number;
  gst_inr: number;
  total_inr: number;
}

/** Splits a priced amount into taxable value, GST and what is payable. */
export function gstSplit(priced: number, gst: PlatformBilling['gst']) {
  const gst_inr = gst === 'added' ? money(priced * GST_PERCENT / 100) : gst === 'included' ? money(priced - priced / (1 + GST_PERCENT / 100)) : 0;
  const total_inr = gst === 'added' ? money(priced + gst_inr) : priced;
  return { subtotal_inr: money(total_inr - gst_inr), gst_inr, total_inr };
}

/** What to say after a rate, so nobody takes it for the amount payable. */
export const gstNote = (gst: PlatformBilling['gst'] = 'added') =>
  gst === 'added' ? ` + ${GST_PERCENT}% GST` : gst === 'included' ? ' (GST included)' : '';

export function quote(minutes: number, rate: number, gst: PlatformBilling['gst']): Quote {
  return { minutes, rate_inr: rate, ...gstSplit(money(minutes * rate), gst) };
}

/** Schools can pay once there is somewhere to send the money and a name for the invoice. */
export function canTakePayments(s: PlatformBilling): boolean {
  return !!s.business_name && !!(s.upi_id || s.qr_image);
}

/** A UPI or bank reference number as typed, or null when it cannot be one. */
export function cleanUtr(input: unknown): string | null {
  const s = String(input ?? '').replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9]{10,30}$/.test(s) ? s : null;
}

/** "EDC/26-27/0004": numbered through each April-to-March financial year. */
export function invoiceNumber(date: string, existing: string[]): string {
  const [y, m] = date.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  const prefix = `EDC/${String(start).slice(2)}-${String(start + 1).slice(2)}/`;
  const last = existing.filter((n) => n.startsWith(prefix)).reduce((max, n) => Math.max(max, Number(n.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(last + 1).padStart(4, '0')}`;
}

export function parsePlatformBilling(input: unknown): { ok: true; settings: PlatformBilling } | { ok: false; error: string } {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
  const gstin = text(raw.gstin, 20).toUpperCase();
  const gst = raw.gst === 'added' || raw.gst === 'included' ? raw.gst : 'none';
  if (gstin && !/^\d{2}[A-Z0-9]{13}$/.test(gstin)) return { ok: false, error: 'A GSTIN is 15 characters, starting with the two-digit state code.' };
  if (gst !== 'none' && !gstin) return { ok: false, error: 'Enter your GSTIN to charge GST.' };
  const upi = text(raw.upi_id, 80);
  if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return { ok: false, error: 'A UPI ID looks like name@bank.' };
  const qr = typeof raw.qr_image === 'string' ? raw.qr_image : '';
  if (qr && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(qr)) return { ok: false, error: 'The QR code must be a PNG, JPG or WebP picture.' };
  if (qr.length > MAX_QR_CHARS) return { ok: false, error: 'The QR picture is too large. Use one under 500 KB.' };
  const packs = [...new Set((Array.isArray(raw.packs) ? raw.packs : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 50 && n <= 100_000).sort((a, b) => a - b).slice(0, 6);
  if (!packs.length) return { ok: false, error: 'Add at least one pack of 50 minutes or more.' };
  return {
    ok: true,
    settings: {
      business_name: text(raw.business_name, 120), address: text(raw.address, 300), gst, upi_id: upi, packs,
      ...(gstin ? { gstin } : {}),
      ...(text(raw.sac_code, 10) ? { sac_code: text(raw.sac_code, 10) } : {}),
      ...(qr ? { qr_image: qr } : {}),
    },
  };
}
