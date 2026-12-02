'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Download, IndianRupee, PhoneCall, ReceiptText } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Card, CardHeader, EmptyState, PageHeader, StatCard, buttonClass, selectClass } from '@/components/admin/ui';
import DailySpendChart, { type DaySpend } from '@/components/admin/callSpend/DailySpendChart';
import TopUpPanel from '@/components/admin/callSpend/TopUpPanel';
import BillRow, { callsText, csvOf, Working, type Charge, type PayTo, type SchoolBill } from '@/components/admin/callSpend/BillRow';
import { dayText, lengthText, periodText, timeText } from '@/components/admin/callSpend/format';
import { addDays, formatInr, money, planLabel } from '@/lib/callBilling';
import { gstNote, gstSplit } from '@/lib/callTopups';
import type { CallBillingPlan, CallBillLine, PlatformBilling } from '@/lib/types';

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
  bills: SchoolBill[];
  charges: Charge[];
  pay_to: PayTo | null;
  online: { test: boolean } | null;
  gst: PlatformBilling['gst'];
}

const RANGES = [
  { key: 'cycle', label: 'This cycle' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
] as const;
type RangeKey = (typeof RANGES)[number]['key'];

const PAGE = 25;
const th = 'px-3 py-2 text-left text-xs font-semibold text-slate-500 whitespace-nowrap';
const td = 'px-3 py-2.5 text-sm text-slate-700 whitespace-nowrap';
const num = 'text-right tabular-nums';

/** First and last day (India dates) of what is being shown. */
function rangeDates(key: RangeKey, today: string, cycleStart: string): { from: string; to: string } {
  const monthStart = `${today.slice(0, 7)}-01`;
  if (key === 'cycle') return { from: cycleStart, to: today };
  if (key === 'month') return { from: monthStart, to: today };
  if (key === 'last_month') {
    const to = addDays(monthStart, -1);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  return { from: addDays(today, 1 - Number(key)), to: today };
}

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

export default function AiSpendPage() {
  const { schoolId } = useAdmin();
  const [data, setData] = useState<Spend | null>(null);
  const [error, setError] = useState('');
  const [range, setRange] = useState<RangeKey | null>(null);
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
    // Only a school billed after each cycle has a cycle to show; everyone else sees the calendar month.
    const key: RangeKey = range ?? (data.payment_mode === 'postpaid' ? 'cycle' : 'month');
    const { from, to } = rangeDates(key, data.today, data.period.start);
    const charges = data.charges.filter((c) => c.date >= from && c.date <= to);
    return { key, from, to, charges, days: daysBetween(from, to, charges) };
  }, [data, range]);

  const header = (
    <PageHeader
      title="AI calling spend"
      description={data
        ? `${formatInr(data.price_per_min_inr)}${gstNote(data.gst)} for each started minute of an answered AI phone call${data.payment_mode === 'postpaid' ? `, billed ${planLabel(data.plan)}` : data.payment_mode === 'prepaid' ? ', from your prepaid minutes' : ''}. Unanswered and busy calls are free.`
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
  const withGst = gstSplit(total, data.gst);
  const nextBill = gstSplit(data.current.amount_inr, data.gst);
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
      {data.payment_mode === null && data.bills.length === 0 && (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">Billing is not set up for your school yet, so these calls are not charged.</p>
      )}

      {data.payment_mode === 'postpaid' && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Not billed yet" value={formatInr(nextBill.total_inr)} hint={`${data.current.minutes} min · ${callsText(data.current.calls)}${data.gst === 'none' ? '' : ' · with GST'}`} Icon={IndianRupee} />
        <StatCard label="To be paid" value={formatInr(data.due_inr)} hint={data.due_inr > 0 ? 'Across your unpaid bills' : 'Nothing is waiting'} Icon={ReceiptText} tone={data.due_inr > 0 ? 'amber' : 'emerald'} />
        <StatCard label="Next bill on" value={dayText(data.period.end)} hint={`Covers ${periodText(data.period.start, data.period.end)}`} Icon={CalendarClock} tone="slate" />
        <StatCard label="Rate" value={formatInr(data.price_per_min_inr)} hint={`Per started minute${gstNote(data.gst)}`} Icon={Clock} tone="slate" />
      </div>}

      {(data.payment_mode === 'postpaid' || data.bills.length > 0) && <Card>
        <CardHeader title="Bills and invoices" description={data.payment_mode === 'postpaid' ? `A bill is raised ${planLabel(data.plan)} for the calls in that time.` : 'Bills for your AI calls.'} />
        {data.bills.length === 0 ? (
          <EmptyState Icon={ReceiptText} title="No bills yet" description={`Your first bill is raised on ${dayText(data.period.end, true)} if calls were charged before then.`} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.bills.map((b) => <BillRow key={b.id} schoolId={schoolId} bill={b} payTo={data.pay_to} online={data.online} onChanged={load} charges={data.charges.filter((c) => c.bill_id === b.id)} />)}
          </ul>
        )}
      </Card>}

      {data.current.lines.length > 0 && (
        <Card>
          <CardHeader title="On your next bill so far" />
          <div className="max-w-md">
            <Working lines={data.current.lines} />
            {data.gst !== 'none' && (
              <dl className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-sm tabular-nums text-slate-700">
                <div className="flex justify-between gap-4"><dt>{data.gst === 'added' ? 'GST 18%' : 'Includes GST 18%'}</dt><dd>{formatInr(nextBill.gst_inr)}</dd></div>
                <div className="flex justify-between gap-4 font-semibold text-slate-900"><dt>Total with GST</dt><dd>{formatInr(nextBill.total_inr)}</dd></div>
              </dl>
            )}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
          Show
          <select value={view.key} onChange={(e) => { setRange(e.target.value as RangeKey); setShown(PAGE); }} className={selectClass}>
            {RANGES.filter((r) => r.key !== 'cycle' || data.payment_mode === 'postpaid').map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>
        <p className="text-sm text-slate-600 tabular-nums">{callsText(view.charges.length)} · {minutes} min · <strong className="text-slate-900">{formatInr(withGst.total_inr)}</strong>{data.gst === 'none' ? '' : <span className="text-slate-500"> with GST ({formatInr(withGst.subtotal_inr)} + {formatInr(withGst.gst_inr)})</span>}</p>
      </div>

      <p className="-mt-2 text-xs text-slate-500">
        {view.from <= view.to ? periodText(view.from, addDays(view.to, 1)) : ''}.
        {view.key === 'cycle'
          ? ` A cycle is the stretch one bill covers. This one runs ${periodText(data.period.start, data.period.end)}, and you are billed ${planLabel(data.plan)}.`
          : view.key === 'month' ? ' The calendar month so far.' : ''}
        {' '}Each answered call counts every minute started, at the rate per minute.
        {data.gst === 'added' ? ' Call amounts here are before 18% GST; your bill adds it.' : ''}
      </p>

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
                    <th className={`${th} ${num}`}>Amount{data.gst === 'added' ? ' before GST' : ''}</th>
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
    </>
  );
}
