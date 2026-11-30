'use client';

import React, { useState } from 'react';
import { formatInr } from '@/lib/callBilling';
import { dayText } from './format';

export interface DaySpend {
  date: string;
  amount_inr: number;
  minutes: number;
  calls: number;
}

/** A round number at or above the largest day, so the gridlines read cleanly. */
function niceMax(max: number): number {
  if (max <= 0) return 100;
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((m) => m * step).find((v) => v >= max)!;
}

/** Spend per day as one series of bars. Point at or tab to a day for its figures. */
export default function DailySpendChart({ days }: { days: DaySpend[] }) {
  const [active, setActive] = useState<number | null>(null);
  const top = niceMax(Math.max(0, ...days.map((d) => d.amount_inr)));
  const shown = active === null ? null : days[active];
  const middle = Math.floor((days.length - 1) / 2);

  return (
    <div>
      <p className="h-5 text-sm text-slate-600 tabular-nums" aria-live="polite">
        {shown
          ? `${dayText(shown.date, true)}: ${formatInr(shown.amount_inr)} · ${shown.minutes} min · ${shown.calls} ${shown.calls === 1 ? 'call' : 'calls'}`
          : 'Point at a day to see its figures.'}
      </p>
      <div className="mt-3 flex gap-2">
        <div className="flex h-44 flex-col justify-between text-right text-[11px] text-slate-500 tabular-nums">
          <span className="-translate-y-1.5">{formatInr(top)}</span>
          <span>{formatInr(top / 2)}</span>
          <span className="translate-y-1.5">₹0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            <div className="absolute inset-x-0 top-0 border-t border-slate-100" />
            <div className="absolute inset-x-0 top-1/2 border-t border-slate-100" />
            <div className="absolute inset-x-0 bottom-0 border-t border-slate-300" />
            <div className="relative flex h-full items-end gap-[2px]" onMouseLeave={() => setActive(null)}>
              {days.map((d, i) => (
                <button
                  key={d.date}
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  aria-label={`${dayText(d.date)}: ${formatInr(d.amount_inr)}, ${d.minutes} minutes`}
                  className={`flex h-full min-w-0 flex-1 items-end justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${active === i ? 'bg-slate-100' : ''}`}
                >
                  {d.amount_inr > 0 && (
                    <span
                      className="block w-full max-w-6 rounded-t-[4px] bg-indigo-600"
                      style={{ height: `${Math.max(2, (d.amount_inr / top) * 100)}%` }}
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-slate-500">
            <span>{days.length > 0 && dayText(days[0].date)}</span>
            {days.length > 4 && <span>{dayText(days[middle].date)}</span>}
            <span>{days.length > 1 && dayText(days[days.length - 1].date)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
