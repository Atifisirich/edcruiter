'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Download, IndianRupee, PhoneCall, ReceiptText } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatCard, buttonClass, selectClass } from '@/components/admin/ui';
import DailySpendChart, { type DaySpend } from '@/components/admin/callSpend/DailySpendChart';
import TopUpPanel from '@/components/admin/callSpend/TopUpPanel';
import { dayText, downloadCsv, lengthText, periodText, timeText } from '@/components/admin/callSpend/format';
import { addDays, formatInr, money, planLabel } from '@/lib/callBilling';
import type { CallBill, CallBillingPlan, CallBillLine, CallCharge } from '@/lib/types';

type Charge = CallCharge & { date: string; candidate_name: string };

interface Spend {
  school_name: string;
  price_per_min_inr: number;
  mode: 'live' | 'demo';
  payment_mode: 'prepaid' | 'postpaid' | null;
  plan: CallBillingPlan;
  today: string;
  period: { start: string; end: string };
  current: { calls: number; minutes: number; amount_inr: number; lines: CallBillLine[] };
  due_inr: number;
  bills: CallBill[];
  charges: Charge[];
}

const RANGES = [
  { key: 'cycle', label: 'This cycle' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
] as const;
type RangeKey = (typeof RANGES)[number]['key'];

const PAGE = 25;
const th = 'px-3 py-2 text-left text-xs font-semibold text-slate-500 whitespace-nowrap';
const td = 'px-3 py-2.5 text-sm text-slate-700 whitespace-nowrap';
const num = 'text-right tabular-nums';

const callsText = (n: number) => `${n} ${n === 1 ? 'call' : 'calls'}`;

function daysBetween(from: string, to: string, charges: Charge[]): DaySpend[] {
  const days: DaySpend[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const list = charges.filter((c) => c.date === date);
    days.push({
      date,
      calls: list.length,
      minutes: list.reduce((n, c) => n + c.minutes, 0),
      amount_inr: money(list.reduce((n, c) => n + c.amount_inr, 0)),
    });
  }
  return days;
}

function csvOf(name: string, charges: Charge[]) {
  downloadCsv(name, [
    ['Date and time (IST)', 'Candidate', 'Call length', 'Billed minutes', 'Rate per minute (INR)', 'Amount (INR)'],
    ...charges.map((c) => [timeText(c.at), c.candidate_name, lengthText(c.duration_sec), c.minutes, c.rate_inr, c.amount_inr]),
  ]);
}

/** The minutes × rate working, one line for each rate that applied. */
function Working({ lines }: { lines: CallBillLine[] }) {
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

function BillRow({ bill, charges }: { bill: CallBill; charges: Charge[] }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{periodText(bill.period_start, bill.period_end)}</p>
          <p className="text-xs text-slate-500">{bill.number} · {callsText(bill.calls)} · {bill.minutes} min</p>
        </div>
        <p className="text-base font-bold text-slate-900 tabular-nums">{formatInr(bill.amount_inr)}</p>
        {bill.status === 'paid'
          ? <Badge tone="emerald">Paid{bill.paid_at ? ` ${new Date(bill.paid_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}` : ''}</Badge>
          : <Badge tone="amber">To be paid</Badge>}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={buttonClass('ghost', 'sm')}>
          {open ? 'Hide' : 'Details'}
        </button>
        <button type="button" onClick={() => csvOf(`${bill.number}.csv`, charges)} className={buttonClass('secondary', 'sm')}>
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
      </div>
      {open && (
        <div className="mt-3 max-w-md rounded-xl border border-slate-200 bg-slate-50 p-4">
          <Working lines={bill.lines} />
          {bill.payment_note && <p className="mt-2 text-xs text-slate-500">Payment note: {bill.payment_note}</p>}
        </div>
      )}
    </li>
  );
}

export default function AiSpendPage() {
  const { schoolId } = useAdmin();
  const [data, setData] = useState<Spend | null>(null);
  const [error, setError] = useState('');
  const [range, setRange] = useState<RangeKey>('cycle');
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/call-billing?school_id=${schoolId}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load the call spend.');
      setData(body);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the call spend.');
    }
  }, [schoolId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const view = useMemo(() => {
    if (!data) return null;
    const from = range === 'cycle' ? data.period.start : addDays(data.today, 1 - Number(range));
    // A cycle set to start in the future has no days yet.
    const to = data.today;
    const charges = data.charges.filter((c) => c.date >= from && c.date <= to);
    return { charges, days: daysBetween(from, to, charges) };
  }, [data, range]);

  const header = (
    <PageHeader
      title="AI calling spend"
      description={data
        ? `${formatInr(data.price_per_min_inr)} for each started minute of an answered AI phone call${data.payment_mode === 'postpaid' ? `, billed ${planLabel(data.plan)}` : data.payment_mode === 'prepaid' ? ', from your prepaid minutes' : ''}. Unanswered and busy calls are free.`
        : 'What your AI phone calls cost, and your bills.'}
    />
  );

  if (error) {
    return (
      <>
        {header}
        <Card>
          <p className="text-sm text-rose-700">{error}</p>
          <button type="button" onClick={() => void load()} className={`${buttonClass('secondary', 'sm')} mt-3`}>Try again</button>
        </Card>
      </>
    );
  }
  if (!data || !view) return <>{header}<p className="text-sm text-slate-500">Loading…</p></>;

  const total = money(view.charges.reduce((n, c) => n + c.amount_inr, 0));
  const minutes = view.charges.reduce((n, c) => n + c.minutes, 0);

  return (
    <>
      {header}
      {data.mode === 'demo' && (
        <p className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          Real phone calls are not switched on yet. Demo calls are never charged.
        </p>
      )}

      {data.payment_mode === 'prepaid' && <TopUpPanel schoolId={schoolId} />}
      {data.payment_mode === null && (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">Billing is not set up for your school yet, so these calls are not charged.</p>
      )}

      {data.payment_mode === 'postpaid' && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Not billed yet" value={formatInr(data.current.amount_inr)} hint={`${data.current.minutes} min · ${callsText(data.current.calls)}`} Icon={IndianRupee} />
        <StatCard label="To be paid" value={formatInr(data.due_inr)} hint={data.due_inr > 0 ? 'Across your unpaid bills' : 'Nothing is waiting'} Icon={ReceiptText} tone={data.due_inr > 0 ? 'amber' : 'emerald'} />
        <StatCard label="Next bill on" value={dayText(data.period.end)} hint={`Covers ${periodText(data.period.start, data.period.end)}`} Icon={CalendarClock} tone="slate" />
        <StatCard label="Rate" value={formatInr(data.price_per_min_inr)} hint="Per started minute" Icon={Clock} tone="slate" />
      </div>}

      {data.current.lines.length > 0 && (
        <Card>
          <CardHeader title="On your next bill so far" />
          <div className="max-w-md"><Working lines={data.current.lines} /></div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
          Show
          <select value={range} onChange={(e) => { setRange(e.target.value as RangeKey); setShown(PAGE); }} className={selectClass}>
            {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>
        <p className="text-sm text-slate-600 tabular-nums">{callsText(view.charges.length)} · {minutes} min · <strong className="text-slate-900">{formatInr(total)}</strong></p>
      </div>

      <Card>
        <CardHeader title="Spend by day" />
        {view.days.length > 0
          ? <DailySpendChart days={view.days} />
          : <p className="text-sm text-slate-500">This cycle starts on {dayText(data.period.start, true)}.</p>}
      </Card>

      <Card>
        <CardHeader
          title="Charged calls"
          action={view.charges.length > 0 && (
            <button type="button" onClick={() => csvOf(`ai-calls-${data.today}.csv`, view.charges)} className={buttonClass('secondary', 'sm')}>
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          )}
        />
        {view.charges.length === 0 ? (
          <EmptyState Icon={PhoneCall} title="No charged calls in this time" description="An AI phone call appears here once the candidate has answered it." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className={th}>When</th>
                    <th className={th}>Candidate</th>
                    <th className={`${th} ${num}`}>Call length</th>
                    <th className={`${th} ${num}`}>Billed min</th>
                    <th className={`${th} ${num}`}>Rate</th>
                    <th className={`${th} ${num}`}>Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {view.charges.slice(0, shown).map((c) => (
                    <tr key={c.call_id}>
                      <td className={td}>{timeText(c.at)}</td>
                      <td className={`${td} max-w-56 truncate`} title={c.candidate_name}>{c.candidate_name}</td>
                      <td className={`${td} ${num}`}>{lengthText(c.duration_sec)}</td>
                      <td className={`${td} ${num}`}>{c.minutes}</td>
                      <td className={`${td} ${num}`}>{formatInr(c.rate_inr)}</td>
                      <td className={`${td} ${num} font-semibold`}>{formatInr(c.amount_inr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {view.charges.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className={`${buttonClass('secondary', 'sm')} mt-3`}>
                Show more ({view.charges.length - shown} left)
              </button>
            )}
          </>
        )}
      </Card>

      {(data.payment_mode === 'postpaid' || data.bills.length > 0) && <Card>
        <CardHeader title="Bills" description={`A bill is raised ${planLabel(data.plan)} for the calls in that time.`} />
        {data.bills.length === 0 ? (
          <EmptyState Icon={ReceiptText} title="No bills yet" description={`Your first bill is raised on ${dayText(data.period.end, true)} if calls were charged before then.`} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.bills.map((b) => <BillRow key={b.id} bill={b} charges={data.charges.filter((c) => c.bill_id === b.id)} />)}
          </ul>
        )}
      </Card>}
    </>
  );
}
