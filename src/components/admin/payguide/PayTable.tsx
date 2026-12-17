'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { digitsOnly } from '@/lib/salary';
import { gradeSummary } from '@/lib/payGuide';
import { displayName, levelLabel, setEdge, setUsual, type EditRole, type EditTier } from '@/lib/payGuideEdit';
import { showAmount, storeAmount } from '@/lib/payGuideBands';

/**
 * The pay table: one row per job, one column per band of experience. A cell is one
 * amount (the usual pay); open it to set the lowest and highest too. Amounts show
 * monthly or yearly; they are always kept as months.
 */
export default function PayTable({
  jobs, yearly, onChange, onOpenJob,
}: {
  jobs: EditRole[];
  yearly: boolean;
  onChange: (next: EditRole) => void;
  onOpenJob: (key: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const unit = yearly ? 'a year' : 'a month';
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const field = (r: EditRole, i: number, t: EditTier, which: 'min' | 'ideal' | 'max', label: string, apply: (t: EditTier, stored: string) => EditTier) => (
    <div className="relative">
      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">₹</span>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={showAmount(t[which], yearly)}
        onChange={(e) => onChange({ ...r, tiers: r.tiers.map((x, at) => (at === i ? apply(x, storeAmount(digitsOnly(e.target.value), yearly)) : x)) })}
        aria-label={`${displayName(r)}, ${levelLabel(t)}, ${label} pay ${unit}`}
        placeholder={label}
        className={`${yearly ? 'w-32' : 'w-28'} pl-6 pr-2 py-2 rounded-lg border border-slate-300 bg-white text-sm tabular-nums focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100`}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Type the <strong>usual pay {unit}</strong> for each job and band. We fill in a lowest and highest around it. Press the arrow under a cell to set the lowest and highest yourself.
      </p>
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2.5 px-3 font-semibold sticky left-0 bg-slate-50">Job</th>
              {jobs[0].tiers.map((t, i) => <th key={i} className="py-2.5 px-3 font-semibold whitespace-nowrap">{levelLabel(t)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {jobs.map((r) => (
              <tr key={r.key}>
                <td className="py-2.5 px-3 min-w-[12rem] sticky left-0 bg-white">
                  <button type="button" onClick={() => onOpenJob(r.key)} className="text-left cursor-pointer">
                    <span className="block font-semibold text-slate-900">{displayName(r)}</span>
                    <span className="block text-xs text-slate-500">{gradeSummary(r.grades)}</span>
                  </button>
                </td>
                {r.tiers.map((t, i) => {
                  const id = `${r.key}:${i}`;
                  const expanded = open.has(id);
                  return (
                    <td key={i} className="py-2 px-3 align-top">
                      <div className="space-y-1.5">
                        {field(r, i, t, 'ideal', 'Usual', setUsual)}
                        {expanded && (
                          <>
                            {field(r, i, t, 'min', 'Lowest', (x, v) => setEdge(x, 'min', v))}
                            {field(r, i, t, 'max', 'Highest', (x, v) => setEdge(x, 'max', v))}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => toggle(id)}
                          aria-expanded={expanded}
                          aria-label={`${expanded ? 'Hide' : 'Show'} lowest and highest for ${displayName(r)}, ${levelLabel(t)}`}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-700 cursor-pointer"
                        >
                          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} {expanded ? 'Less' : 'Lowest and highest'}
                        </button>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
