'use client';

/** One of a school's call bills: its invoice, its working, and how to pay it. */

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Badge, buttonClass, inputClass } from '@/components/admin/ui';
import { formatInr } from '@/lib/callBilling';
import type { CallBill, CallBillLine, CallCharge } from '@/lib/types';
import PayOnline from './PayOnline';
import { dayText, downloadCsv, lengthText, periodText, timeText } from './format';

export type Charge = CallCharge & { date: string; candidate_name: string };
export type SchoolBill = CallBill & { subtotal_inr: number; gst_inr: number; total_inr: number };
export interface PayTo { business_name: string; upi_id: string; qr_image: string | null }

export const callsText = (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`;

export function csvOf(name: string, charges: Charge[]) {
  downloadCsv(name, [
    ['Date and time (IST)', 'Candidate', 'Call length', 'Billed minutes', 'Rate per minute (INR)', 'Amount (INR)'],
    ...charges.map((c) => [timeText(c.at), c.candidate_name, lengthText(c.duration_sec), c.minutes, c.rate_inr, c.amount_inr]),
  ]);
}

/** The minutes × rate working, one line for each rate that applied. */
export function Working({ lines }: { lines: CallBillLine[] }) {
  return (
    <ul className="space-y-1 text-sm text-slate-700 tabular-nums">
      {lines.map((l) => (
        <li key={l.rate_inr} className="flex justify-between gap-4">
          <span>{l.minutes} min × {formatInr(l.rate_inr)} ({callsText(l.calls)})</span>
          <span className="font-semibold">{formatInr(l.amount_inr)}</span>
        </li>
      ))}
    </ul>
  );
}

function PayForm({ schoolId, bill, payTo, onPaid }: { schoolId: string; bill: SchoolBill; payTo: PayTo; onPaid: () => Promise<void> }) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/call-billing?school_id=${schoolId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bill_id: bill.id, utr }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not send the payment details.');
      await onPaid();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the payment details.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-5 rounded-2xl border border-slate-200 p-4 sm:flex-row">
      {payTo.qr_image && (
        // eslint-disable-next-line @next/next/no-img-element -- a data: URL saved by the platform owner
        <img src={payTo.qr_image} alt={`Payment QR code for ${payTo.business_name}`} className="h-48 w-48 self-start rounded-xl border border-slate-200 object-contain" />
      )}
      <div className="min-w-0 flex-1 space-y-3">
        <p className="text-sm text-slate-700">
          1. Pay <strong>{formatInr(bill.total_inr)}</strong> to <strong>{payTo.business_name}</strong>
          {payTo.upi_id && <> (UPI ID <strong className="break-all">{payTo.upi_id}</strong>)</>}.
        </p>
        <label className="block text-sm font-medium text-slate-700">
          2. Enter the UPI reference number from your payment app
          <input value={utr} onChange={(e) => setUtr(e.target.value)} required minLength={10} maxLength={40} placeholder="For example 432109876543" className={`${inputClass} mt-1 block max-w-xs`} />
        </label>
        <button type="submit" disabled={busy} className={buttonClass('primary')}>{busy ? 'Sending…' : 'I have paid'}</button>
        {error && <p role="alert" className="text-sm font-semibold text-rose-700">{error}</p>}
      </div>
    </form>
  );
}

export default function BillRow({ schoolId, bill, charges, payTo, online, onChanged }: {
  schoolId: string; bill: SchoolBill; charges: Charge[]; payTo: PayTo | null; online: { test: boolean } | null; onChanged: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const due = bill.status === 'due';

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{periodText(bill.period_start, bill.period_end)}</p>
          <p className="text-xs text-slate-500">{bill.invoice?.no ?? bill.number} · {callsText(bill.calls)} · {bill.minutes} min</p>
        </div>
        <p className="text-base font-bold text-slate-900 tabular-nums">{formatInr(bill.total_inr)}</p>
        {!due
          ? <Badge tone="emerald">Paid{bill.paid_at ? ` ${dayText(bill.paid_at.slice(0, 10))}` : ''}</Badge>
          : bill.claim
            ? <Badge tone="slate">Checking payment</Badge>
            : <Badge tone="amber">To be paid</Badge>}
        {bill.invoice && (
          <a href={`/api/call-billing/invoice?school_id=${schoolId}&id=${bill.id}`} className={buttonClass('secondary', 'sm')}>
            <Download className="h-3.5 w-3.5" /> Invoice
          </a>
        )}
        {due && !bill.claim && (payTo || online) && (
          <button type="button" onClick={() => setPaying((v) => !v)} aria-expanded={paying} className={buttonClass('primary', 'sm')}>
            {paying ? 'Close' : 'Pay'}
          </button>
        )}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={buttonClass('ghost', 'sm')}>
          {open ? 'Hide' : 'Details'}
        </button>
      </div>
      {due && bill.claim && <p className="mt-2 text-xs text-slate-500">You sent reference {bill.claim.utr}. We mark the bill paid once we see the money.</p>}
      {due && bill.claim_rejected && <p className="mt-2 text-xs font-semibold text-rose-700">Your last payment details were not accepted: {bill.claim_rejected}</p>}
      {due && !payTo && !online && <p className="mt-2 text-xs text-slate-500">Online payment is not set up yet. Contact Edcruiter to pay this bill.</p>}
      {paying && due && !bill.claim && online && (
        <div className="mt-3 rounded-2xl border border-slate-200 p-4">
          <PayOnline schoolId={schoolId} order={{ kind: 'bill', bill_id: bill.id }} amountInr={bill.total_inr} test={online.test} onPaid={onChanged} />
        </div>
      )}
      {paying && due && !bill.claim && payTo && <PayForm schoolId={schoolId} bill={bill} payTo={payTo} onPaid={async () => { setPaying(false); await onChanged(); }} />}
      {open && (
        <div className="mt-3 max-w-md rounded-xl border border-slate-200 bg-slate-50 p-4">
          <Working lines={bill.lines} />
          {bill.gst_inr > 0 && <p className="mt-2 text-xs text-slate-500">Taxable value {formatInr(bill.subtotal_inr)} + GST {formatInr(bill.gst_inr)}</p>}
          {bill.payment_note && <p className="mt-2 text-xs text-slate-500">Payment note: {bill.payment_note}</p>}
          <button type="button" onClick={() => csvOf(`${bill.number}.csv`, charges)} className={`${buttonClass('secondary', 'sm')} mt-3`}>
            <Download className="h-3.5 w-3.5" /> Calls on this bill (CSV)
          </button>
        </div>
      )}
    </li>
  );
}
