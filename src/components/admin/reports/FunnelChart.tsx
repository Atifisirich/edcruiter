import React from 'react';
import type { FunnelStep } from '@/lib/hiringDashboard';

/** Stage by stage: how many reached each step, and how many were lost since the step before. */
export default function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  return (
    <ol className="space-y-3" aria-label="Hiring funnel">
      {steps.map((s, i) => (
        <li key={s.key}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="font-medium text-slate-800"><span className="text-slate-400 tabular-nums mr-1.5">{i + 1}.</span>{s.label}</span>
            <span className="tabular-nums text-slate-600">
              <strong className="text-slate-900">{s.count}</strong> · {s.percentOfApplied}% of applied
              {s.dropOffPercent !== null && s.dropOffPercent > 0 && <span className="ml-2 text-rose-700 font-medium">−{s.dropOffPercent}% lost</span>}
            </span>
          </div>
          <div
            className="mt-1.5 h-3 rounded-full bg-slate-100 overflow-hidden"
            role="img"
            aria-label={`${s.label}: ${s.count} people, ${s.percentOfApplied} percent of those who applied${s.dropOffPercent ? `, ${s.dropOffPercent} percent fewer than the step before` : ''}`}
          >
            <div className="h-full rounded-full bg-indigo-600" style={{ width: `${Math.max(s.count > 0 ? 2 : 0, s.percentOfApplied)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}
