'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, Flame, Info } from 'lucide-react';
import { Card, CardHeader, EmptyState } from '@/components/admin/ui';
import { campusFunnel, declineSummary, funnelTotal, vacancyFunnel, type FunnelCounts } from '@/lib/vacancy';
import type { Candidate, PublicVacancy } from '@/lib/types';

type NumberKey = Exclude<keyof FunnelCounts, 'declineReasons'>;

interface Column {
  key: NumberKey;
  label: string;
  /** How the number is counted, in plain words. Shown on the header and in the list under the table. */
  rule: string;
  group: 'Pipeline' | 'Offer' | 'Outcome' | null;
  tone?: string;
}

const COLUMNS: Column[] = [
  { key: 'openings', label: 'Openings', group: null, rule: 'The number of teachers the vacancy asks for. A vacancy with no number counts as one.' },
  { key: 'applied', label: 'Applied', group: 'Pipeline', rule: 'Everyone linked to the vacancy: applied through its link or added for it. Older applicants are matched by subject, grades and campus. People still on a lead list are left out.' },
  { key: 'inTest', label: 'In test', group: 'Pipeline', rule: 'Invited or started the test, not finished every stage yet, and not closed (not selected, rejected, declined or set aside).' },
  { key: 'shortlisted', label: 'Shortlisted', group: 'Pipeline', rule: 'Shortlisted and not selected yet. Anyone closed (rejected, declined or set aside) is left out.' },
  { key: 'selected', label: 'Selected', group: 'Pipeline', rule: 'The school gave the final yes. Counts people who later joined, but not anyone who declined or was rejected.' },
  { key: 'offerSent', label: 'Offer sent', group: 'Offer', rule: 'An offer letter was sent.' },
  { key: 'offerAccepted', label: 'Accepted', group: 'Offer', rule: 'The teacher accepted the offer, on their link or through staff.' },
  { key: 'declined', label: 'Declined by candidate', group: 'Offer', tone: 'text-rose-700', rule: 'The teacher said no or withdrew, at any point. The reasons they gave are listed under the number.' },
  { key: 'rejected', label: 'Rejected by school', group: 'Outcome', tone: 'text-rose-700', rule: 'The school said no. Someone who declined is counted there instead, never in both.' },
  { key: 'notResponding', label: 'Not responding', group: 'Outcome', tone: 'text-amber-700', rule: 'Set aside as not responding (no reply, no pick-up, never started).' },
  { key: 'joined', label: 'Joined', group: 'Outcome', tone: 'text-emerald-700', rule: 'Actually came and joined the school. A vacancy is filled by people who joined, up to its openings. Selected people still waiting to join, and those who did not join, are noted under the number.' },
  { key: 'stillOpen', label: 'Still open', group: 'Outcome', tone: 'text-indigo-700 font-bold', rule: 'Openings minus joined, on open vacancies only. A closed vacancy has nothing still open.' },
];

const GROUPS: { name: Column['group']; span: number }[] = [];
for (const c of COLUMNS) {
  const last = GROUPS[GROUPS.length - 1];
  if (last && last.name === c.group) last.span += 1;
  else GROUPS.push({ name: c.group, span: 1 });
}

const groupStart = (i: number) => i > 0 && COLUMNS[i - 1].group !== COLUMNS[i].group;

interface Row {
  key: string;
  counts: FunnelCounts;
  name: React.ReactNode;
  /** Where the numbers link to, when they belong to one vacancy. */
  href?: string;
}

function Cell({ row, col, index }: { row: Row; col: Column; index: number }) {
  const n = row.counts[col.key];
  const value = row.href && n > 0 && col.key !== 'openings' && col.key !== 'stillOpen'
    ? <Link href={row.href} className="hover:underline underline-offset-2">{n}</Link>
    : n;
  let note: string | null = null;
  if (col.key === 'declined' && n > 0) note = declineSummary(row.counts.declineReasons);
  if (col.key === 'joined') {
    const bits = [];
    if (row.counts.waitingToJoin > 0) bits.push(`${row.counts.waitingToJoin} waiting`);
    if (row.counts.notJoined > 0) bits.push(`${row.counts.notJoined} did not join`);
    note = bits.join(' · ') || null;
  }
  return (
    <td className={`px-3 py-2.5 text-right align-top ${groupStart(index) ? 'border-l border-slate-100' : ''}`}>
      <span className={`font-mono tabular-nums ${n === 0 ? 'text-slate-300' : col.tone ?? 'text-slate-900'}`}>{value}</span>
      {note && <span className="block text-[10px] leading-tight text-slate-500 font-medium whitespace-nowrap mt-0.5">{note}</span>}
    </td>
  );
}

/**
 * The hiring funnel against openings, campus by campus or vacancy by vacancy:
 * how many applied, are in the test, were shortlisted, selected, offered,
 * accepted, declined, rejected, went quiet and joined, and how many places
 * are still open. Every column says how it is counted. Used on the vacancies
 * page and in the report.
 */
export default function BranchOpeningsCard({ jobs, candidates, loading }: { jobs: PublicVacancy[]; candidates: Candidate[]; loading?: boolean }) {
  const [view, setView] = useState<'campus' | 'vacancy'>('campus');

  const campusRows = useMemo(() => campusFunnel(jobs, candidates), [jobs, candidates]);
  const vacancyRows = useMemo(
    () => jobs.map((j) => vacancyFunnel(j, candidates)).sort((a, b) => b.stillOpen - a.stillOpen || a.branch.localeCompare(b.branch) || a.title.localeCompare(b.title)),
    [jobs, candidates],
  );
  const total = useMemo(() => funnelTotal(campusRows), [campusRows]);

  const rows: Row[] = view === 'campus'
    ? campusRows.map((r) => ({
        key: r.key,
        counts: r,
        name: (
          <>
            <Link href={`/admin/jobs?campus=${encodeURIComponent(r.branch)}`} className="hover:text-indigo-700">{r.branch}</Link>
            <span className="block text-[10px] font-medium text-slate-500">{r.vacancies} {r.vacancies === 1 ? 'vacancy' : 'vacancies'}</span>
            {r.urgent > 0 && (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                <Flame className="w-3 h-3" /> {r.urgent} urgent
              </span>
            )}
          </>
        ),
      }))
    : vacancyRows.map((v) => ({
        key: v.jobId,
        counts: v,
        href: `/admin/candidates?job=${encodeURIComponent(v.jobId)}`,
        name: (
          <>
            <Link href={`/admin/candidates?job=${encodeURIComponent(v.jobId)}`} className="hover:text-indigo-700">{v.title}</Link>
            <span className="block text-[10px] font-medium text-slate-500">
              {v.branch}{v.closed ? ' · Closed' : ''}
            </span>
          </>
        ),
      }));

  const toggle = (
    <div role="group" aria-label="Show the table" className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
      {(['campus', 'vacancy'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => setView(v)}
          className={`px-3 py-1.5 rounded-[10px] cursor-pointer transition-colors ${view === v ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
        >
          {v === 'campus' ? 'By campus' : 'By vacancy'}
        </button>
      ))}
    </div>
  );

  return (
    <Card>
      <CardHeader
        title="Openings by campus"
        description="From applied to joined, against the openings. A place counts as filled only when the teacher joins."
        action={jobs.length > 0 ? toggle : undefined}
      />
      {jobs.length === 0 ? (
        <EmptyState Icon={Building2} title={loading ? 'Loading vacancies…' : 'No vacancies yet'} description={loading ? undefined : 'Post a vacancy and its campus shows up here.'} />
      ) : (
        <>
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-sm min-w-[1100px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-slate-400">
                  <th className="sticky left-0 z-10 bg-white px-3 pt-1" />
                  {GROUPS.map((g, i) => (
                    <th key={i} colSpan={g.span} className={`px-3 pt-1 font-bold text-center ${g.name ? 'border-b border-slate-200' : ''} ${i > 0 ? 'border-l border-slate-100' : ''}`}>
                      {g.name ?? ''}
                    </th>
                  ))}
                </tr>
                <tr className="text-[11px] uppercase tracking-wide text-slate-500 align-bottom">
                  <th className="sticky left-0 z-10 bg-white px-3 py-2 font-bold text-left">{view === 'campus' ? 'Campus' : 'Vacancy'}</th>
                  {COLUMNS.map((c, i) => (
                    <th key={c.key} scope="col" className={`px-3 py-2 font-bold text-right ${groupStart(i) ? 'border-l border-slate-100' : ''}`}>
                      <span className="inline-flex items-start justify-end gap-1">
                        <span className="max-w-[90px] leading-tight">{c.label}</span>
                        <span title={c.rule} className="text-slate-400 hover:text-slate-700 cursor-help shrink-0">
                          <Info className="w-3 h-3" aria-hidden="true" />
                          <span className="sr-only">{c.rule}</span>
                        </span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left font-semibold text-slate-900 align-top min-w-[160px]">{r.name}</th>
                    {COLUMNS.map((c, i) => <Cell key={c.key} row={r} col={c} index={i} />)}
                  </tr>
                ))}
              </tbody>
              {rows.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-bold">
                    <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2.5 text-left text-slate-900">{view === 'campus' ? 'All campuses' : 'All vacancies'}</th>
                    {COLUMNS.map((c, i) => <Cell key={c.key} row={{ key: 'total', counts: total, name: null }} col={c} index={i} />)}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <details className="mt-4 group rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold text-slate-700 select-none">How these numbers are counted</summary>
            <dl className="mt-3 space-y-2 text-slate-600">
              {COLUMNS.map((c) => (
                <div key={c.key}>
                  <dt className="inline font-semibold text-slate-900">{c.label}: </dt>
                  <dd className="inline">{c.rule}</dd>
                </div>
              ))}
              <div>
                <dt className="inline font-semibold text-slate-900">Waiting to join: </dt>
                <dd className="inline">Selected, and not yet marked as joined or as not joining.</dd>
              </div>
              <div>
                <dt className="inline font-semibold text-slate-900">Did not join: </dt>
                <dd className="inline">Selected, but marked as not turning up.</dd>
              </div>
              <p className="pt-1 text-xs text-slate-500">Each person is counted at most once in each column, and some people appear in more than one column (for example Selected, Offer sent and Joined).</p>
            </dl>
          </details>
        </>
      )}
    </Card>
  );
}
