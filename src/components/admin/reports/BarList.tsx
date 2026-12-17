import React from 'react';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';
import { Card, CardHeader } from '@/components/admin/ui';
import type { BreakdownRow } from '@/lib/hiringDashboard';

/** A ranked list of horizontal bars: label, bar, count. One colour, so the length is the message. */
export default function BarList({ title, description, rows, emptyText = 'Nothing to show for this period yet.' }: { title: string; description?: string; rows: BreakdownRow[]; emptyText?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card>
      <CardHeader title={title} description={description} />
      {rows.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-500">
          <BarChart3 className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" /> {emptyText}
        </div>
      ) : (
        <ul className="space-y-3" aria-label={title}>
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium text-slate-800" title={r.label}>
                  {r.href ? <Link href={r.href} className="hover:text-indigo-700 hover:underline underline-offset-2">{r.label}</Link> : r.label}
                </span>
                <span className="shrink-0 tabular-nums text-slate-600"><strong className="text-slate-900">{r.count}</strong> · {r.percent}%</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden" role="img" aria-label={`${r.label}: ${r.count}, ${r.percent} percent`}>
                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(2, (r.count / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
