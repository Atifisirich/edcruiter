'use client';

/**
 * What AI calling cost and what it brought, in one row: for the lead
 * screening page (recruiters) and the school's overview. Links to the full report.
 */

import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { CallingReport } from '@/lib/callingReport';

export const inr = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

export function useCallingReport(schoolId: string, range = 'month', source?: string): { report: CallingReport | null; rate: number | null; failed: boolean } {
  const [state, setState] = React.useState<{ report: CallingReport | null; rate: number | null; failed: boolean }>({ report: null, rate: null, failed: false });
  React.useEffect(() => {
    let live = true;
    const q = new URLSearchParams({ school_id: schoolId, range, ...(source ? { source } : {}) });
    fetch(`/api/calling-report?${q}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (live) setState(r.ok ? { report: d.report, rate: d.price_per_min_inr ?? null, failed: false } : { report: null, rate: null, failed: true });
      })
      .catch(() => { if (live) setState({ report: null, rate: null, failed: true }); });
    return () => { live = false; };
  }, [schoolId, range, source]);
  return state;
}

/** hideWhenEmpty: show nothing (not even while loading) unless calls were made this month, for pages where calling is a side topic. */
export default function SpendStrip({ schoolId, title = 'AI calling this month', hideWhenEmpty = false }: { schoolId: string; title?: string; hideWhenEmpty?: boolean }) {
  const { report: r, rate, failed } = useCallingReport(schoolId);
  if (failed || (hideWhenEmpty && (!r || r.calls === 0))) return null;
  if (!r) return <div className="h-28 rounded-3xl bg-slate-100 animate-pulse" aria-hidden />;
  const good = r.funnel.find((f) => f.key === 'good_fit')!.people;
  const joined = r.funnel.find((f) => f.key === 'joined')!.people;
  const tiles: { label: string; value: string; note: string; strong?: boolean }[] = [
    { label: 'Spent', value: inr(r.spent_inr), note: rate ? `${inr(rate)} a minute · ${r.minutes} min` : `${r.minutes} min` },
    { label: 'Calls', value: String(r.calls), note: `${r.answered_calls} answered · ${inr(r.per_answered_call_inr)} each` },
    { label: 'Good fits', value: String(good), note: `${r.funnel[2].percent_of_called}% of people called` },
    { label: '₹ per good fit', value: inr(r.per_good_fit_inr), note: 'what one good fit cost', strong: true },
    { label: 'Joined', value: String(joined), note: joined ? `${inr(r.per_hire_inr)} per teacher hired` : 'nobody yet', strong: joined > 0 },
  ];
  return (
    <section aria-label={title} className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-black text-slate-900">{title}</h2>
        <Link href="/admin/leads/report" className="inline-flex items-center gap-1 text-sm font-bold text-indigo-600 hover:text-indigo-800">
          See the calling report <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
      {r.calls === 0 ? (
        <p className="text-sm text-slate-500">No AI calls yet this month.{r.demo_calls ? ` ${r.demo_calls} demo calls were made; they cost nothing and are not counted.` : ''}</p>
      ) : (
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {tiles.map((t) => (
            <div key={t.label} className={`rounded-2xl border p-3 ${t.strong ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200'}`}>
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t.label}</dt>
              <dd className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900">{t.value}</dd>
              <dd className="text-[11px] text-slate-500 leading-snug">{t.note}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
