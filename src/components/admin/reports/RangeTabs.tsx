'use client';

import React from 'react';
import type { ReportRange } from '@/lib/managementReport';

export const RANGE_OPTIONS: { key: ReportRange; label: string; long: string }[] = [
  { key: '7', label: '7 days', long: 'Last 7 days' },
  { key: '30', label: '30 days', long: 'Last 30 days' },
  { key: '90', label: '90 days', long: 'Last 90 days' },
  { key: 'all', label: 'All time', long: 'All time' },
];

/** The 7 / 30 / 90 / all period picker used on the Overview and Reports. */
export default function RangeTabs({ value, onChange, className = '' }: { value: ReportRange; onChange: (r: ReportRange) => void; className?: string }) {
  return (
    <div role="group" aria-label="Period" className={`inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-sm font-semibold print:hidden ${className}`}>
      {RANGE_OPTIONS.map((x) => (
        <button
          key={x.key}
          type="button"
          aria-pressed={value === x.key}
          onClick={() => onChange(x.key)}
          className={`px-3 py-1.5 rounded-[10px] cursor-pointer transition-colors ${value === x.key ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}
