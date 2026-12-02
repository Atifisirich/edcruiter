'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { Building2, Flame } from 'lucide-react';
import { Card, CardHeader, EmptyState } from '@/components/admin/ui';
import { branchOpenings } from '@/lib/vacancy';
import type { Candidate, PublicVacancy } from '@/lib/types';

/**
 * Campus by campus: how many people are wanted, how many are placed and how
 * many places are still open. Used on the vacancies page and in the report.
 */
export default function BranchOpeningsCard({ jobs, candidates, loading }: { jobs: PublicVacancy[]; candidates: Candidate[]; loading?: boolean }) {
  const rows = useMemo(() => branchOpenings(jobs, candidates), [jobs, candidates]);
  const total = rows.reduce((a, r) => ({ openings: a.openings + r.openings, filled: a.filled + r.filled, stillOpen: a.stillOpen + r.stillOpen }), { openings: 0, filled: 0, stillOpen: 0 });

  return (
    <Card>
      <CardHeader title="Openings by campus" description="How many people each campus wants, how many are placed, and how many places are still open." />
      {rows.length === 0 ? (
        <EmptyState Icon={Building2} title={loading ? 'Loading vacancies…' : 'No vacancies yet'} description={loading ? undefined : 'Post a vacancy and its campus shows up here.'} />
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-bold">Campus</th>
                <th className="px-3 py-2 font-bold text-right">Vacancies</th>
                <th className="px-3 py-2 font-bold text-right">Openings</th>
                <th className="px-3 py-2 font-bold text-right">Filled</th>
                <th className="px-3 py-2 font-bold text-right">Still open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">
                    <Link href={`/admin/jobs?campus=${encodeURIComponent(r.branch)}`} className="hover:text-indigo-700">{r.branch}</Link>
                    {r.urgent > 0 && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        <Flame className="w-3 h-3" /> {r.urgent} urgent
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.vacancies}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.openings}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{r.filled}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-indigo-700">{r.stillOpen}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 font-bold text-slate-900">
                  <td className="px-3 py-2.5">All campuses</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">{rows.reduce((n, r) => n + r.vacancies, 0)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">{total.openings}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{total.filled}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-indigo-700">{total.stillOpen}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </Card>
  );
}
