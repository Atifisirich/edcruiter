/**
 * Invoices as one-page PDFs, for a paid top-up or a cycle bill. The figures come
 * from the saved record, so downloading again always gives the same invoice. An
 * unpaid bill also shows how to pay it.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { pdfSafe } from './profilePdf';
import { GST_PERCENT } from './callTopups';
import { addDays } from './callBilling';
import type { CallBill, CallBillInvoice, CallTopup, PlatformBilling } from './types';

const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const RULE = rgb(0.89, 0.91, 0.94);
const BRAND = rgb(0.31, 0.27, 0.9);
const LEFT = 48;
const RIGHT = 547;

// The built-in PDF fonts have no rupee sign.
const rs = (n: number) => `Rs ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

interface InvoiceData {
  no: string;
  date: string;
  seller: CallBillInvoice['seller'];
  buyer?: { name: string; contact: string; email: string };
  items: { description: string; minutes: number; rate_inr: number; amount_inr: number }[];
  note?: string;
  subtotal_inr: number;
  gst_inr: number;
  total_inr: number;
  totalLabel: string;
  footer: string[];
  qr?: string;
}

export function invoicePdf(t: CallTopup): Promise<Uint8Array> {
  const seller = t.seller ?? { business_name: 'Edcruiter', address: '' };
  return render({
    no: t.invoice_no ?? '',
    date: dayOf(t.decided_at ?? t.requested_at),
    seller,
    buyer: t.buyer,
    items: [{ description: `AI calling minutes${seller.sac_code ? ` (SAC ${seller.sac_code})` : ''}`, minutes: t.minutes, rate_inr: t.rate_inr, amount_inr: t.minutes * t.rate_inr }],
    note: t.list_rate_inr > t.rate_inr ? `Standard rate ${rs(t.list_rate_inr)} per minute. You save ${rs(t.minutes * (t.list_rate_inr - t.rate_inr))}.` : undefined,
    subtotal_inr: t.subtotal_inr,
    gst_inr: t.gst_inr,
    total_inr: t.total_inr,
    totalLabel: 'Total paid',
    footer: [`${t.online ? 'Paid online through Razorpay' : 'Paid by UPI'}. Reference: ${t.utr ?? '-'}`],
  });
}

export function billInvoicePdf(bill: CallBill, settings: PlatformBilling): Promise<Uint8Array> {
  const inv = bill.invoice!;
  const paid = bill.status === 'paid';
  const sac = inv.seller.sac_code ? ` (SAC ${inv.seller.sac_code})` : '';
  const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const last = addDays(bill.period_end, -1);
  return render({
    no: inv.no,
    date: dayOf(inv.issued_at),
    seller: inv.seller,
    buyer: inv.buyer,
    items: bill.lines.map((l) => ({ description: `AI calling minutes${sac}`, minutes: l.minutes, rate_inr: l.rate_inr, amount_inr: l.amount_inr })),
    note: `Answered AI phone calls from ${short(bill.period_start)} to ${short(last)}: ${bill.calls} ${bill.calls === 1 ? 'call' : 'calls'}. Bill ${bill.number}.`,
    subtotal_inr: inv.subtotal_inr,
    gst_inr: inv.gst_inr,
    total_inr: inv.total_inr,
    totalLabel: paid ? 'Total paid' : 'Amount due',
    footer: paid
      ? [`Paid${bill.paid_at ? ` on ${dayOf(bill.paid_at)}` : ''}.${bill.payment_note ? ` ${bill.payment_note}` : ''}`]
      : [
        settings.upi_id ? `Pay by UPI to ${settings.upi_id}.` : 'Please pay this amount.',
        'After paying, open AI calling spend in Edcruiter and enter the UPI reference number.',
      ],
    qr: paid ? undefined : settings.qr_image,
  });
}

async function render(d: InvoiceData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  let y = 785;

  const draw = (s: string, x: number, o: { f?: PDFFont; size?: number; color?: typeof INK; right?: boolean } = {}) => {
    const f = o.f ?? font;
    const size = o.size ?? 10;
    const text = pdfSafe(s).replace(/\n/g, ' ');
    page.drawText(text, { x: o.right ? x - f.widthOfTextAtSize(text, size) : x, y, size, font: f, color: o.color ?? INK });
  };
  const wrap = (s: string, width: number) => {
    const lines: string[] = [];
    let line = '';
    for (const word of pdfSafe(s).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, 10) > width) { lines.push(line); line = word; } else line = next;
    }
    return line ? [...lines, line] : lines;
  };
  const rule = () => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1, color: RULE });

  const seller = d.seller;

  draw(seller.gstin && d.gst_inr > 0 ? 'TAX INVOICE' : 'INVOICE', LEFT, { f: bold, size: 18, color: BRAND });
  draw(d.no, RIGHT, { f: bold, size: 12, right: true });
  y -= 18;
  draw(`Date: ${d.date}`, RIGHT, { right: true, color: MUTED });
  y -= 22;

  draw(seller.business_name, LEFT, { f: bold, size: 12 });
  y -= 15;
  for (const line of wrap(seller.address, 300)) { draw(line, LEFT, { color: MUTED }); y -= 13; }
  if (seller.gstin) { draw(`GSTIN: ${seller.gstin}`, LEFT, { color: MUTED }); y -= 13; }
  y -= 14;
  rule();
  y -= 20;

  draw('Billed to', LEFT, { color: MUTED });
  y -= 15;
  draw(d.buyer?.name ?? '', LEFT, { f: bold, size: 11 });
  y -= 14;
  for (const line of [d.buyer?.contact, d.buyer?.email].filter(Boolean) as string[]) { draw(line, LEFT, { color: MUTED }); y -= 13; }
  y -= 18;

  rule();
  y -= 16;
  draw('Description', LEFT, { f: bold });
  draw('Minutes', 360, { f: bold, right: true });
  draw('Rate', 450, { f: bold, right: true });
  draw('Amount', RIGHT, { f: bold, right: true });
  y -= 8;
  rule();
  y -= 18;
  for (const [i, item] of d.items.entries()) {
    if (i) y -= 15;
    draw(item.description, LEFT);
    draw(item.minutes.toLocaleString('en-IN'), 360, { right: true });
    draw(rs(item.rate_inr), 450, { right: true });
    draw(rs(item.amount_inr), RIGHT, { right: true });
  }
  if (d.note) {
    y -= 15;
    draw(d.note, LEFT, { color: MUTED });
  }
  y -= 14;
  rule();
  y -= 20;

  const total = (label: string, value: string, strong = false) => {
    draw(label, 450, { right: true, f: strong ? bold : font, size: strong ? 12 : 10 });
    draw(value, RIGHT, { right: true, f: strong ? bold : font, size: strong ? 12 : 10 });
    y -= strong ? 20 : 16;
  };
  if (d.gst_inr > 0) {
    total('Taxable value', rs(d.subtotal_inr));
    total(`GST ${GST_PERCENT}%`, rs(d.gst_inr));
  }
  total(d.totalLabel, rs(d.total_inr), true);

  y -= 10;
  for (const line of [...d.footer, 'This is a computer-generated invoice.']) {
    draw(line, LEFT, { color: MUTED });
    y -= 14;
  }

  if (d.qr) {
    // pdf-lib reads PNG and JPEG only; a WebP code is left off and the UPI ID above still works.
    const image = d.qr.startsWith('data:image/png') ? await pdf.embedPng(d.qr).catch(() => null)
      : d.qr.startsWith('data:image/jpeg') ? await pdf.embedJpg(d.qr).catch(() => null) : null;
    if (image) {
      const size = image.scaleToFit(150, 150);
      page.drawImage(image, { x: LEFT, y: y - size.height - 6, ...size });
    }
  }

  return pdf.save();
}
