'use client';

/** The platform owner's side of top-ups: payments to confirm, and how schools pay. */

import React, { useCallback, useEffect, useState } from 'react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { formatInr } from '@/lib/callBilling';
import { COMPANY, SUPPORT_PHONE } from '@/lib/company';
import type { CallTopup, PlatformBilling } from '@/lib/types';
import { timeText } from './format';

const label = 'flex flex-col gap-1 text-xs font-semibold text-slate-600';

function PaymentSettings() {
  const [s, setS] = useState<PlatformBilling | null>(null);
  const [packs, setPacks] = useState('');
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void fetch('/api/platform-billing').then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return;
      // Nothing saved yet: offer the company's own details. They count only once saved.
      setS(d.settings.business_name ? d.settings : {
        ...d.settings,
        business_name: `Edcruiter (a unit of ${COMPANY.legalName})`,
        address: `${COMPANY.address}. CIN: ${COMPANY.cin}. Phone: ${SUPPORT_PHONE}`,
        gstin: COMPANY.gstin,
      });
      setUnsaved(!d.settings.business_name);
      setPacks(d.settings.packs.join(', '));
    });
  }, []);
  if (!s) return null;
  const patch = (p: Partial<PlatformBilling>) => { setS({ ...s, ...p }); setMessage(null); };

  const pickQr = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 500_000) { setMessage({ ok: false, text: 'Use a QR picture under 500 KB.' }); return; }
    const reader = new FileReader();
    reader.onload = () => patch({ qr_image: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch('/api/platform-billing', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...s, packs: packs.split(/[,\s]+/).filter(Boolean).map(Number) }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { setS(d.settings); setPacks(d.settings.packs.join(', ')); setUnsaved(false); }
    setMessage(res.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: d.error || 'Could not save.' });
    setBusy(false);
  };

  return (
    <details className="rounded-xl border border-slate-200 p-3" open={unsaved || !s.business_name}>
      <summary className="cursor-pointer text-sm font-bold text-slate-900">Payment and invoice settings</summary>
      <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
        {unsaved && <p className="text-xs font-semibold text-amber-700 sm:col-span-2">Filled in from your company details and not saved yet. GST is set to add 18% on top. Add your UPI ID or QR, then save.</p>}
        <label className={label}>Business name on invoices<input value={s.business_name} onChange={(e) => patch({ business_name: e.target.value })} className={inputClass} /></label>
        <label className={label}>UPI ID<input value={s.upi_id} onChange={(e) => patch({ upi_id: e.target.value })} placeholder="name@bank" className={inputClass} /></label>
        <label className={`${label} sm:col-span-2`}>Business address<input value={s.address} onChange={(e) => patch({ address: e.target.value })} className={inputClass} /></label>
        <label className={label}>GSTIN (leave empty if not registered)<input value={s.gstin ?? ''} onChange={(e) => patch({ gstin: e.target.value })} className={inputClass} /></label>
        <label className={label}>
          GST
          <select value={s.gst} onChange={(e) => patch({ gst: e.target.value as PlatformBilling['gst'] })} className={inputClass}>
            <option value="none">Do not charge GST</option>
            <option value="added">Add 18% on top of the price</option>
            <option value="included">Price already includes 18%</option>
          </select>
        </label>
        <label className={label}>SAC code (ask your accountant)<input value={s.sac_code ?? ''} onChange={(e) => patch({ sac_code: e.target.value })} className={inputClass} /></label>
        <label className={label}>Packs, in minutes<input value={packs} onChange={(e) => setPacks(e.target.value)} className={inputClass} /></label>
        <label className={label}>
          Payment QR picture
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pickQr(e.target.files?.[0])} className="text-xs" />
        </label>
        {s.qr_image && (
          <div className="flex items-end gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL */}
            <img src={s.qr_image} alt="Current payment QR code" className="h-24 w-24 rounded-lg border border-slate-200 object-contain" />
            <button type="button" onClick={() => patch({ qr_image: undefined })} className={buttonClass('ghost', 'sm')}>Remove</button>
          </div>
        )}
        <div className="flex items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>{busy ? 'Saving…' : 'Save payment settings'}</button>
          {message && <span role="status" className={`text-xs font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</span>}
        </div>
      </form>
    </details>
  );
}

export default function TopUpAdmin({ names, onChanged }: { names: Record<string, string>; onChanged: () => Promise<void> }) {
  const [topups, setTopups] = useState<CallTopup[]>([]);
  const [refunds, setRefunds] = useState<{ payment_id: string; school_id: string; amount_inr: number }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/call-topups');
    if (!res.ok) return;
    const data = await res.json();
    setTopups(data.topups);
    setRefunds(data.refunds ?? []);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const decide = async (t: CallTopup, approve: boolean) => {
    let note = '';
    if (approve) {
      if (!window.confirm(`Have you seen ${formatInr(t.total_inr)} arrive with reference ${t.utr}? This adds ${t.minutes} minutes and issues the invoice.`)) return;
    } else {
      const typed = window.prompt('Why is it not accepted? The school sees this.', 'Payment not received');
      if (typed === null) return;
      note = typed;
    }
    setBusy(true);
    setError('');
    const res = await fetch(`/api/call-topups?school_id=${t.school_id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: t.id, approve, note }),
    });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error || 'Could not update the top-up.');
    await Promise.all([load(), onChanged()]);
    setBusy(false);
  };

  const pending = topups.filter((t) => t.status === 'pending');

  return (
    <div className="space-y-3">
      {pending.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <h3 className="text-sm font-bold text-amber-950">Payments to confirm ({pending.length})</h3>
          <ul className="divide-y divide-amber-200">
            {pending.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 py-2 text-xs text-slate-700">
                <span className="min-w-0 flex-1">
                  <strong className="text-slate-900">{names[t.school_id] ?? t.school_id}</strong> · {t.minutes} min · ref <strong className="break-all">{t.utr}</strong> · {timeText(t.requested_at)} · {t.requested_by}
                </span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">{formatInr(t.total_inr)}</span>
                <button type="button" disabled={busy} onClick={() => void decide(t, true)} className={buttonClass('primary', 'sm')}>Money received</button>
                <button type="button" disabled={busy} onClick={() => void decide(t, false)} className={buttonClass('secondary', 'sm')}>Reject</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {refunds.length > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-slate-700">
          <h3 className="text-sm font-bold text-rose-900">Paid twice: refund these in Razorpay</h3>
          <ul>
            {refunds.map((r) => <li key={r.payment_id}>{names[r.school_id] ?? r.school_id} · {formatInr(r.amount_inr)} · {r.payment_id}</li>)}
          </ul>
        </div>
      )}
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <PaymentSettings />
    </div>
  );
}
