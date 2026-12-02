'use client';

/**
 * The platform owner's AI call billing: each school's price per minute and
 * billing cycle, what it has run up, and its bills to mark as paid.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ReceiptIndianRupee } from 'lucide-react';
import { Badge, buttonClass, inputClass } from '@/components/admin/ui';
import { formatInr, MAX_CYCLE_DAYS } from '@/lib/callBilling';
import { gstNote, gstSplit } from '@/lib/callTopups';
import type { CallBill, CallBillingPlan, PlatformBilling } from '@/lib/types';
import { dayText, periodText } from './format';
import TopUpAdmin from './TopUpAdmin';

interface Row {
  id: string;
  name: string;
  price_per_min_inr: number;
  custom_price: boolean;
  payment_mode: 'prepaid' | 'postpaid' | null;
  minutes_left: number;
  plan: CallBillingPlan;
  period: { start: string; end: string };
  current: { calls: number; minutes: number; amount_inr: number };
  due_inr: number;
  bills: (CallBill & { total_inr: number })[];
  unbilled_free: { calls: number; minutes: number; amount_inr: number };
  reminded_at: string | null;
}

type Choice = '7' | '14' | 'month' | 'custom';

const choiceOf = (p: CallBillingPlan): Choice => (p.every === 'month' ? 'month' : p.days === 7 ? '7' : p.days === 14 ? '14' : 'custom');

const label = 'flex flex-col gap-1 text-xs font-semibold text-slate-600';

async function send(method: 'PUT' | 'PATCH', schoolId: string, body: unknown, route = 'call-billing') {
  const res = await fetch(`/api/${route}?school_id=${schoolId}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not save.');
}

function SchoolBilling({ row, gst, onChanged }: { row: Row; gst: PlatformBilling['gst']; onChanged: () => Promise<void> }) {
  const [price, setPrice] = useState(String(row.price_per_min_inr));
  const [choice, setChoice] = useState<Choice>(choiceOf(row.plan));
  const [days, setDays] = useState(String(row.plan.days));
  const [startOn, setStartOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [showBills, setShowBills] = useState(false);
  const [mode, setMode] = useState<'' | 'prepaid' | 'postpaid'>(row.payment_mode ?? '');

  const give = () => {
    const typed = window.prompt(`Add minutes to ${row.name} without a payment (use a minus number to take back):`, '');
    if (!typed) return;
    const note = window.prompt('Why? The school sees this.', 'Opening balance');
    if (!note) return;
    void run(() => send('PATCH', row.id, { grant_minutes: Number(typed), note }, 'call-topups'), 'Minutes updated.');
  };

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      await onChanged();
      setMessage({ ok: true, text: done });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setBusy(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await send('PUT', row.id, {
        mode,
        price_per_min_inr: price,
        every: choice === 'month' ? 'month' : 'days',
        days: choice === 'custom' ? Number(days) : Number(choice === 'month' ? 30 : choice),
        start_on: startOn,
      });
      setStartOn('');
    }, 'Saved.');
  };

  const mark = (bill: Row['bills'][number], paid: boolean) => {
    let note = '';
    if (paid) {
      const typed = window.prompt(`Mark ${bill.number} (${formatInr(bill.total_inr)}) as paid. Payment reference (optional):`, bill.claim ? `Ref ${bill.claim.utr}` : '');
      if (typed === null) return;
      note = typed;
    } else if (!window.confirm(`Mark ${bill.number} as not paid?`)) return;
    void run(() => send('PATCH', row.id, { bill_id: bill.id, paid, note }), paid ? 'Marked paid.' : 'Marked not paid.');
  };

  const remind = () => {
    const message = window.prompt(`Email ${row.name}'s admins and show a notice in their dashboard until they have paid. Add a line (optional):`, '');
    if (message === null) return;
    setBusy(true);
    setMessage(null);
    void (async () => {
      try {
        const res = await fetch(`/api/call-billing?school_id=${row.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ remind: true, message }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not send the reminder.');
        await onChanged();
        setMessage(data.emailed > 0
          ? { ok: true, text: `Reminder sent: ${data.emailed} email(s) and a dashboard notice.` }
          : { ok: false, text: 'The dashboard notice is on, but no email could be sent.' });
      } catch (err) {
        setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not send the reminder.' });
      } finally {
        setBusy(false);
      }
    })();
  };

  const billPast = () => {
    const f = row.unbilled_free;
    if (!window.confirm(`Bill ${row.name} for ${f.calls} earlier calls (${f.minutes} minutes, ${formatInr(f.amount_inr)}${gstNote(gst)} = ${formatInr(gstSplit(f.amount_inr, gst).total_inr)}) that are free right now? The school will see this bill as money to pay.`)) return;
    void run(() => send('PATCH', row.id, { bill_past_calls: true }), 'Bill raised.');
  };

  const reject = (bill: CallBill) => {
    const note = window.prompt('Why is it not accepted? The school sees this.', 'Payment not received');
    if (note === null) return;
    void run(() => send('PATCH', row.id, { bill_id: bill.id, reject_claim: true, note }), 'Payment details rejected.');
  };

  const owes = row.due_inr > 0 || (row.payment_mode === 'prepaid' && row.minutes_left <= 0);
  const claimed = row.bills.filter((b) => b.status === 'due' && b.claim).length;

  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">{row.name}</h3>
        <p className="text-xs text-slate-600 tabular-nums">
          {row.payment_mode === null && 'Billing not set up: calls are not charged'}
          {row.payment_mode === 'prepaid' && <>Prepaid · <strong className={row.minutes_left <= 0 ? 'text-rose-700' : 'text-slate-900'}>{row.minutes_left} minutes left</strong></>}
          {row.payment_mode === 'postpaid' && <>
            Not billed yet <strong className="text-slate-900">{formatInr(gstSplit(row.current.amount_inr, gst).total_inr)}</strong>{gst === 'none' ? '' : ' with GST'} ({row.current.minutes} min)
            {' · '}Next bill {dayText(row.period.end)}
          </>}
          {row.due_inr > 0 && <>{' · '}To be paid <strong className="text-amber-700">{formatInr(row.due_inr)}</strong></>}
        </p>
      </div>

      <form onSubmit={save} className="flex flex-wrap items-end gap-3">
        <label className={label}>
          Price per minute before GST (₹){!row.custom_price && <span className="sr-only">, standard rate</span>}
          <input type="number" min={0} max={1000} step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputClass} !w-32`} />
        </label>
        <label className={label}>
          How they pay
          <select required value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className={`${inputClass} !w-48`}>
            <option value="" disabled>Choose…</option>
            <option value="prepaid">Prepaid top-ups</option>
            <option value="postpaid">Bill after each cycle</option>
          </select>
        </label>
        {mode === 'postpaid' && <label className={label}>
          Bill
          <select value={choice} onChange={(e) => setChoice(e.target.value as Choice)} className={`${inputClass} !w-44`}>
            <option value="7">Every week</option>
            <option value="14">Every 2 weeks</option>
            <option value="month">Every calendar month</option>
            <option value="custom">Every … days</option>
          </select>
        </label>}
        {mode === 'postpaid' && choice === 'custom' && (
          <label className={label}>
            Days
            <input type="number" min={1} max={MAX_CYCLE_DAYS} required value={days} onChange={(e) => setDays(e.target.value)} className={`${inputClass} !w-24`} />
          </label>
        )}
        {mode === 'postpaid' && <label className={label}>
          Restart cycle on (optional)
          <input type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} className={`${inputClass} !w-44`} />
        </label>}
        <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>{busy ? 'Saving…' : 'Save'}</button>
        {row.payment_mode === 'prepaid' && <button type="button" onClick={give} disabled={busy} className={buttonClass('secondary', 'sm')}>Add minutes</button>}
        <button type="button" onClick={() => setShowBills((v) => !v)} aria-expanded={showBills} className={buttonClass('secondary', 'sm')}>
          Bills ({row.bills.length}){claimed > 0 && ` · ${claimed} to confirm`}
        </button>
        {owes && <button type="button" onClick={remind} disabled={busy} className={buttonClass('secondary', 'sm')}>Send payment reminder</button>}
        {row.unbilled_free.calls > 0 && <button type="button" onClick={billPast} disabled={busy} className={buttonClass('secondary', 'sm')}>
          Bill earlier calls ({formatInr(gstSplit(row.unbilled_free.amount_inr, gst).total_inr)}{gst === 'none' ? '' : ' with GST'})
        </button>}
        {message && <span role="status" className={`text-xs font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</span>}
      </form>
      {owes && row.reminded_at && <p className="text-xs text-slate-500">Last reminder sent {dayText(row.reminded_at.slice(0, 10))}.</p>}

      {showBills && (
        row.bills.length === 0 ? <p className="text-xs text-slate-500">No bills yet.</p> : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3">
            {row.bills.some((b) => !b.invoice) && <li className="py-2 text-xs text-amber-700">Fill in the business name under Payment and invoice settings to create the invoices.</li>}
            {row.bills.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-2.5 text-xs text-slate-600">
                <span className="min-w-0 flex-1">
                  <strong className="text-slate-900">{periodText(b.period_start, b.period_end)}</strong> · {b.number} · {b.minutes} min
                  {b.payment_note && ` · ${b.payment_note}`}
                  {b.status === 'due' && b.claim && <> · <strong className="text-slate-900">Says paid, ref {b.claim.utr}</strong></>}
                </span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">{formatInr(b.total_inr)}</span>
                <Badge tone={b.status === 'paid' ? 'emerald' : 'amber'}>{b.status === 'paid' ? 'Paid' : 'To be paid'}</Badge>
                {b.invoice && <a href={`/api/call-billing/invoice?school_id=${row.id}&id=${b.id}`} className={buttonClass('secondary', 'sm')}>Invoice</a>}
                {b.status === 'due' && b.claim && <button type="button" disabled={busy} onClick={() => reject(b)} className={buttonClass('secondary', 'sm')}>Not received</button>}
                <button type="button" disabled={busy} onClick={() => mark(b, b.status !== 'paid')} className={buttonClass('secondary', 'sm')}>
                  {b.status === 'paid' ? 'Undo' : 'Mark paid'}
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </li>
  );
}

export default function CallBillingAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [gst, setGst] = useState<PlatformBilling['gst']>('added');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/call-billing');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load the call billing.');
      setRows(data.schools);
      if (data.gst) setGst(data.gst);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the call billing.');
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="glass-card rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-3">
      <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
        <ReceiptIndianRupee className="w-5 h-5 text-indigo-600" /> AI Call Billing
      </h2>
      <TopUpAdmin names={Object.fromEntries((rows ?? []).map((r) => [r.id, r.name]))} onChanged={load} />
      <p className="text-xs text-slate-500">
        Every school sees the standard ₹8 a minute plus 18% GST and pays the price you set here, plus GST. Nothing is charged until you choose how a school pays;
        calls made before that are free. A prepaid school&apos;s calls pause when its minutes run out.
      </p>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      {!rows && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {rows && (
        <ul className="divide-y divide-slate-100">
          {rows.map((r) => <SchoolBilling key={r.id} row={r} gst={gst} onChanged={load} />)}
        </ul>
      )}
    </div>
  );
}
