/**
 * The invoice for a paid top-up, as a one-page PDF. Everything on it comes from
 * the top-up record, so downloading it again always gives the same invoice.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { pdfSafe } from './profilePdf';
import { GST_PERCENT } from './callTopups';
import type { CallTopup } from './types';

const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const RULE = rgb(0.89, 0.91, 0.94);
const BRAND = rgb(0.31, 0.27, 0.9);
const LEFT = 48;
const RIGHT = 547;

// The built-in PDF fonts have no rupee sign.
const rs = (n: number) => `Rs ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function invoicePdf(t: CallTopup): Promise<Uint8Array> {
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

  const seller = t.seller ?? { business_name: 'Edcruiter', address: '' };
  const date = new Date(t.decided_at ?? t.requested_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

  draw(seller.gstin && t.gst_inr > 0 ? 'TAX INVOICE' : 'INVOICE', LEFT, { f: bold, size: 18, color: BRAND });
  draw(t.invoice_no ?? '', RIGHT, { f: bold, size: 12, right: true });
  y -= 18;
  draw(`Date: ${date}`, RIGHT, { right: true, color: MUTED });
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
  draw(t.buyer?.name ?? '', LEFT, { f: bold, size: 11 });
  y -= 14;
  for (const line of [t.buyer?.contact, t.buyer?.email].filter(Boolean) as string[]) { draw(line, LEFT, { color: MUTED }); y -= 13; }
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
  const priced = t.minutes * t.rate_inr;
  draw(`AI calling minutes${seller.sac_code ? ` (SAC ${seller.sac_code})` : ''}`, LEFT);
  draw(t.minutes.toLocaleString('en-IN'), 360, { right: true });
  draw(rs(t.rate_inr), 450, { right: true });
  draw(rs(priced), RIGHT, { right: true });
  if (t.list_rate_inr > t.rate_inr) {
    y -= 15;
    draw(`Standard rate ${rs(t.list_rate_inr)} per minute. You save ${rs(t.minutes * (t.list_rate_inr - t.rate_inr))}.`, LEFT, { color: MUTED });
  }
  y -= 14;
  rule();
  y -= 20;

  const total = (label: string, value: string, strong = false) => {
    draw(label, 450, { right: true, f: strong ? bold : font, size: strong ? 12 : 10 });
    draw(value, RIGHT, { right: true, f: strong ? bold : font, size: strong ? 12 : 10 });
    y -= strong ? 20 : 16;
  };
  if (t.gst_inr > 0) {
    total('Taxable value', rs(t.subtotal_inr));
    total(`GST ${GST_PERCENT}%`, rs(t.gst_inr));
  }
  total('Total paid', rs(t.total_inr), true);

  y -= 10;
  draw(`Paid by UPI. Reference: ${t.utr ?? '-'}`, LEFT, { color: MUTED });
  y -= 14;
  draw('This is a computer-generated invoice.', LEFT, { color: MUTED });

  return pdf.save();
}
