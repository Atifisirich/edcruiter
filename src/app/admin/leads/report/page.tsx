'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { buttonClass, selectClass } from '@/components/admin/ui';
import { inr, useCallingReport } from '@/components/admin/callingReport/SpendStrip';
import { CALLING_RANGES, callingReportCsv, OTHER_CALLS, reportSentence, SHORT_CALL_SEC, type CallingRange, type CallingReport } from '@/lib/callingReport';

const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** One measure per day as thin bars, one colour; point at or tab to a day for its figure. */
function DayBars({ days, value, label, format, tone }: {
  days: CallingReport['days']; value: (d: CallingReport['days'][number]) => number; label: string; format: (n: number) => string; tone: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...days.map(value));
  const shown = active === null ? null : days[active];
  return (
    <figure className="space-y-1.5">
      <figcaption className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold text-slate-700">{label}</span>
        <span className="text-slate-500 tabular-nums" aria-live="polite">{shown ? `${dayLabel(shown.day)}: ${format(value(shown))}` : `Highest: ${format(max)}`}</span>
      </figcaption>
      <div className="flex h-28 items-end gap-[2px] border-b border-slate-200" onMouseLeave={() => setActive(null)}>
        {days.map((d, i) => (
          <button key={d.day} type="button" onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
            aria-label={`${dayLabel(d.day)}: ${format(value(d))}`}
            className="group flex h-full min-w-[3px] flex-1 items-end cursor-default focus:outline-none">
            <span className={`block w-full rounded-t-[4px] ${tone} ${active === i ? 'opacity-100' : active === null ? 'opacity-90' : 'opacity-40'} group-focus-visible:ring-2 group-focus-visible:ring-indigo-300`}
              style={{ height: value(d) > 0 ? `${Math.max(3, (value(d) / max) * 100)}%` : '0%' }} />
          </button>
        ))}
      </div>
      {days.length > 1 && (
        <div className="flex justify-between text-[11px] text-slate-500 tabular-nums"><span>{dayLabel(days[0].day)}</span><span>{dayLabel(days[days.length - 1].day)}</span></div>
      )}
    </figure>
  );
}

/** What AI calling cost the school and what came of it: for admins, management and recruiters. */
export default function CallingReportPage() {
  const { schoolId } = useAdmin();
  const [range, setRange] = useState<CallingRange>('month');
  const [source, setSource] = useState('');
  // The uploads to choose from come from the whole period, so picking one does not hide the others.
  const all = useCallingReport(schoolId, range);
  const one = useCallingReport(schoolId, range, source || undefined);
  const r = source ? one.report : all.report;
  const rate = all.rate;
  const periodLabel = CALLING_RANGES.find((x) => x.key === range)!.label;
  const sourceName = source ? all.report?.sources.find((s) => s.id === source)?.name : '';

  const download = () => {
    if (!r) return;
    const blob = new Blob([callingReportCsv(r)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ai-calling-report-${range}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/admin/leads" className="text-xs font-bold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 print:hidden"><ArrowLeft className="w-3.5 h-3.5" /> Lead screening</Link>
          <h1 className="text-2xl font-black text-slate-900">AI calling report</h1>
          <p className="text-sm text-slate-500">What the AI screening calls cost and what the school got for the money.{rate ? ` Your rate: ${inr(rate)} a minute, answered calls only.` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <select value={range} onChange={(e) => setRange(e.target.value as CallingRange)} className={selectClass} aria-label="Period">
            {CALLING_RANGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={selectClass} aria-label="Upload">
            <option value="">All uploads</option>
            {(all.report?.sources ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="button" onClick={download} disabled={!r} className={buttonClass('secondary', 'sm')}><Download className="w-4 h-4" /> Spreadsheet</button>
          <button type="button" onClick={() => window.print()} className={buttonClass('secondary', 'sm')}><Printer className="w-4 h-4" /> Print or PDF</button>
        </div>
      </div>

      {all.failed ? (
        <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-800">Could not load the report. Reload the page to try again.</p>
      ) : !r ? (
        <div className="space-y-4">{[0, 1, 2].map((i) => <div key={i} className="h-40 rounded-3xl bg-slate-100 animate-pulse" />)}</div>
      ) : (
        <>
          <section className="rounded-3xl bg-indigo-950 p-5 text-white">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-200">{sourceName || 'All uploads'}</p>
            <p className="mt-1 text-lg font-semibold leading-snug sm:text-xl">{reportSentence(r, periodLabel)}</p>
            {r.demo_calls > 0 && <p className="mt-1 text-xs text-indigo-200">{r.demo_calls} demo calls in this period cost nothing and are left out.</p>}
            {r.calls > 0 && (
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Spent', inr(r.spent_inr)],
                  ['₹ per answered call', inr(r.per_answered_call_inr)],
                  ['₹ per good fit', inr(r.per_good_fit_inr)],
                  ['₹ per teacher hired', inr(r.per_hire_inr)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-2xl bg-white/10 p-3">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-indigo-200">{k}</dt>
                    <dd className="text-2xl font-bold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {r.calls > 0 && (
            <>
              <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                <div>
                  <h2 className="text-base font-black text-slate-900">From call to joining</h2>
                  <p className="text-sm text-slate-500">Everyone called {periodLabel.toLowerCase()}, and how far they have got by today. “₹ each” is the whole spend divided by the people at that step.</p>
                </div>
                <ol className="space-y-2">
                  {r.funnel.map((f) => (
                    <li key={f.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:grid-cols-[11rem_minmax(0,1fr)_4rem_6rem] items-center gap-x-3 text-sm">
                      <span className="font-semibold text-slate-700">{f.label}</span>
                      <span className="h-3 rounded-full bg-slate-100 overflow-hidden" role="img" aria-label={`${f.people} people, ${f.percent_of_called}% of people called`}>
                        <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${f.people ? Math.max(1.5, f.percent_of_called) : 0}%` }} />
                      </span>
                      <span className="text-right font-black tabular-nums text-slate-900">{f.people}<span className="ml-1 text-xs font-medium text-slate-500 sm:hidden">· {inr(f.per_person_inr)}</span></span>
                      <span className="hidden text-right tabular-nums text-slate-600 sm:block">{f.key === 'called' ? '' : `${inr(f.per_person_inr)} each`}</span>
                    </li>
                  ))}
                </ol>
              </section>

              {!source && r.sources.length > 0 && (
                <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
                  <div className="p-5 pb-3">
                    <h2 className="text-base font-black text-slate-900">Upload by upload</h2>
                    <p className="text-sm text-slate-500">Which lists were worth calling. Cheapest good fit first.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[46rem] text-sm">
                      <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-5 py-2 font-semibold">Upload</th>
                          <th className="px-3 py-2 font-semibold text-right">Spent</th>
                          <th className="px-3 py-2 font-semibold text-right">Calls</th>
                          <th className="px-3 py-2 font-semibold text-right">Answered</th>
                          <th className="px-3 py-2 font-semibold text-right">Good fits</th>
                          <th className="px-3 py-2 font-semibold text-right">₹ per good fit</th>
                          <th className="px-3 py-2 font-semibold text-right">Joined</th>
                          <th className="px-5 py-2 font-semibold text-right">₹ per hire</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {r.sources.map((s) => (
                          <tr key={s.id}>
                            <td className="px-5 py-2.5 font-semibold text-slate-900">
                              {s.id === OTHER_CALLS ? s.name : <Link href={`/admin/leads/${s.id}`} className="hover:text-indigo-700">{s.name}</Link>}
                            </td>
                            <td className="px-3 py-2.5 text-right">{inr(s.spent_inr)}</td>
                            <td className="px-3 py-2.5 text-right">{s.calls}</td>
                            <td className="px-3 py-2.5 text-right">{s.answered} <span className="text-xs text-slate-500">({s.answer_rate}%)</span></td>
                            <td className="px-3 py-2.5 text-right">{s.good_fits} <span className="text-xs text-slate-500">({s.good_fit_rate}%)</span></td>
                            <td className="px-3 py-2.5 text-right font-bold text-slate-900">{inr(s.per_good_fit_inr)}</td>
                            <td className="px-3 py-2.5 text-right">{s.joined}</td>
                            <td className="px-5 py-2.5 text-right">{inr(s.per_hire_inr)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <div className="grid gap-5 lg:grid-cols-2">
                <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
                  <div>
                    <h2 className="text-base font-black text-slate-900">Where the money went</h2>
                    <p className="text-sm text-slate-500">By what became of each person called. Calls nobody answered cost nothing.</p>
                  </div>
                  <ul className="space-y-2">
                    {r.money.map((m) => (
                      <li key={m.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
                        <span className="text-slate-700">{m.label} <span className="text-xs text-slate-500">· {m.people} {m.people === 1 ? 'person' : 'people'}</span></span>
                        <span className="font-bold tabular-nums text-slate-900">{inr(m.spent_inr)}</span>
                        <span className="col-span-2 h-2 rounded-full bg-slate-100 overflow-hidden" aria-hidden>
                          <span className={`block h-full rounded-full ${m.key === 'good_fit' ? 'bg-emerald-500' : 'bg-slate-400'}`} style={{ width: `${r.spent_inr ? Math.max(1.5, (m.spent_inr / r.spent_inr) * 100) : 0}%` }} />
                        </span>
                      </li>
                    ))}
                  </ul>
                  {r.short_calls.calls > 0 && (
                    <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
                      {r.short_calls.calls} answered {r.short_calls.calls === 1 ? 'call' : 'calls'} lasted under {SHORT_CALL_SEC} seconds ({inr(r.short_calls.spent_inr)}): often a wrong number or someone hanging up. Cleaner lead lists cut this.
                    </p>
                  )}
                </section>

                <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-black text-slate-900">Day by day</h2>
                    <p className="text-sm text-slate-500">Point at a day for its figure.</p>
                  </div>
                  <DayBars days={r.days} value={(d) => d.spent_inr} label="Spent" format={(n) => inr(n)} tone="bg-indigo-500" />
                  <DayBars days={r.days} value={(d) => d.good_fits} label="Good fits found on calls" format={(n) => `${n} ${n === 1 ? 'good fit' : 'good fits'}`} tone="bg-emerald-500" />
                </section>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
