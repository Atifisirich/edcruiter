'use client';

/**
 * A prepaid school's minutes: what is left, packs to buy, the QR to pay, and
 * past top-ups with their invoices.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Badge, Card, CardHeader, buttonClass, inputClass } from '@/components/admin/ui';
import { formatInr } from '@/lib/callBilling';
import { gstNote, type Quote } from '@/lib/callTopups';
import type { CallTopup } from '@/lib/types';
import { timeText } from './format';
import PayOnline from './PayOnline';

interface TopUps {
  prepaid: boolean;
  minutes_left: number;
  rate_inr: number;
  list_rate_inr: number;
  gst: 'none' | 'added' | 'included';
  packs: Quote[];
  pay_to: { business_name: string; upi_id: string; qr_image: string | null } | null;
  topups: CallTopup[];
  online: { test: boolean } | null;
  /** Unpaid bills: no packs can be bought until they are paid. */
  owed: { count: number; total_inr: number; checking: boolean } | null;
}

const STATUS = { pending: ['amber', 'Checking payment'], paid: ['emerald', 'Added'], rejected: ['rose', 'Not accepted'] } as const;
const GST_NOTE = { none: '', added: 'including 18% GST', included: 'GST included' } as const;

export default function TopUpPanel({ schoolId }: { schoolId: string }) {
  const [data, setData] = useState<TopUps | null>(null);
  const [pack, setPack] = useState<number | null>(null);
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/call-topups?school_id=${schoolId}`);
    if (res.ok) setData(await res.json());
    else setMessage({ ok: false, text: 'Could not load your minutes. Refresh the page.' });
  }, [schoolId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  if (!data) return message ? <p className="text-sm text-rose-700">{message.text}</p> : null;
  if (!data.prepaid) return null;

  const chosen = data.owed ? undefined : data.packs.find((p) => p.minutes === pack);
  const discount = data.list_rate_inr > data.rate_inr ? Math.round((1 - data.rate_inr / data.list_rate_inr) * 100) : 0;
  const pending = data.topups.filter((t) => t.status === 'pending').reduce((n, t) => n + t.minutes, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/call-topups?school_id=${schoolId}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: chosen.minutes, utr }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not send the payment details.');
      setPack(null);
      setUtr('');
      await load();
      setMessage({ ok: true, text: 'Thank you. Your minutes are added once we see the payment.' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not send the payment details.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Calling minutes" description="Buy minutes in advance. Each answered call uses one minute for every minute started." />
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <div>
          <p className="text-sm font-medium text-slate-500">Minutes left</p>
          <p className={`text-3xl font-bold tracking-tight ${data.minutes_left <= 0 ? 'text-rose-600' : 'text-slate-900'}`}>{data.minutes_left.toLocaleString('en-IN')}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-slate-500">Your price per minute</p>
          <p className="flex items-baseline gap-2">
            {discount > 0 && <s className="text-lg text-slate-400">{formatInr(data.list_rate_inr)}</s>}
            <span className="text-3xl font-bold tracking-tight text-slate-900">{formatInr(data.rate_inr)}</span>
            {data.gst !== 'none' && <span className="text-sm font-semibold text-slate-500">{gstNote(data.gst)}</span>}
            {discount > 0 && <Badge tone="emerald">{discount}% off</Badge>}
          </p>
        </div>
        {pending > 0 && <p className="text-sm text-amber-700">{pending.toLocaleString('en-IN')} minutes waiting for payment check</p>}
      </div>
      {data.minutes_left <= 0 && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">AI calls are paused until you top up.</p>}

      {data.owed && (
        <div role="status" className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">
            {data.owed.checking
              ? `We are checking your payment of ${formatInr(data.owed.total_inr)}.`
              : `Please pay ${formatInr(data.owed.total_inr)} first.`}
          </p>
          <p>
            {data.owed.checking
              ? 'You can buy more minutes as soon as we confirm it.'
              : `You have ${data.owed.count === 1 ? 'a bill' : `${data.owed.count} bills`} to pay. Pay ${data.owed.count === 1 ? 'it' : 'them'} under Bills and invoices below; then you can buy minutes.`}
          </p>
        </div>
      )}

      {!data.owed && <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Minute packs">
        {data.packs.map((p) => (
          <button key={p.minutes} type="button" aria-pressed={pack === p.minutes} onClick={() => { setPack(p.minutes); setMessage(null); }}
            className={`cursor-pointer rounded-2xl border p-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${pack === p.minutes ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-indigo-300'}`}>
            <span className="block text-lg font-bold text-slate-900">{p.minutes.toLocaleString('en-IN')} minutes</span>
            <span className="block text-sm font-semibold text-slate-700">{formatInr(p.total_inr)}</span>
            {data.gst !== 'none' && <span className="block text-xs text-slate-500">{GST_NOTE[data.gst]}</span>}
          </button>
        ))}
      </div>}

      {chosen && data.online && (
        <div className="mt-5 rounded-2xl border border-slate-200 p-4">
          <PayOnline key={chosen.minutes} schoolId={schoolId} order={{ kind: 'topup', minutes: chosen.minutes }} amountInr={chosen.total_inr} test={data.online.test} onPaid={load} />
        </div>
      )}
      {chosen && !data.pay_to && !data.online && <p className="mt-4 text-sm text-slate-600">Online payment is not set up yet. Contact Edcruiter to buy this pack.</p>}
      {chosen && data.pay_to && (
        <form onSubmit={submit} className="mt-5 flex flex-col gap-5 rounded-2xl border border-slate-200 p-4 sm:flex-row">
          {data.pay_to.qr_image && (
            // eslint-disable-next-line @next/next/no-img-element -- a data: URL saved by the platform owner
            <img src={data.pay_to.qr_image} alt={`Payment QR code for ${data.pay_to.business_name}`} className="h-48 w-48 self-start rounded-xl border border-slate-200 object-contain" />
          )}
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-sm text-slate-700">
              1. Pay <strong>{formatInr(chosen.total_inr)}</strong> to <strong>{data.pay_to.business_name}</strong>
              {data.pay_to.upi_id && <> (UPI ID <strong className="break-all">{data.pay_to.upi_id}</strong>)</>}.
            </p>
            <label className="block text-sm font-medium text-slate-700">
              2. Enter the UPI reference number from your payment app
              <input value={utr} onChange={(e) => setUtr(e.target.value)} required minLength={10} maxLength={40} placeholder="For example 432109876543" className={`${inputClass} mt-1 max-w-xs`} />
            </label>
            <button type="submit" disabled={busy} className={buttonClass('primary')}>{busy ? 'Sending…' : 'I have paid'}</button>
          </div>
        </form>
      )}
      {message && <p role="status" className={`mt-3 text-sm font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}

      {data.topups.length > 0 && (
        <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
          {data.topups.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">{t.minutes.toLocaleString('en-IN')} minutes{t.source === 'grant' ? ' from Edcruiter' : ''}</p>
                <p className="text-xs text-slate-500">
                  {timeText(t.requested_at)}{t.invoice_no && ` · ${t.invoice_no}`}{t.utr && ` · ${t.online ? 'Online, ' : ''}Ref ${t.utr}`}{t.note && ` · ${t.note}`}
                </p>
              </div>
              {t.total_inr > 0 && <span className="text-sm font-bold tabular-nums text-slate-900">{formatInr(t.total_inr)}</span>}
              <Badge tone={STATUS[t.status][0]}>{STATUS[t.status][1]}</Badge>
              {t.invoice_no && (
                <a href={`/api/call-topups/invoice?school_id=${schoolId}&id=${t.id}`} className={buttonClass('secondary', 'sm')}>
                  <Download className="h-3.5 w-3.5" /> Invoice
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
