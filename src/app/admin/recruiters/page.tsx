'use client';

import React, { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, PageHeader, buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import { formatMinutes, type DayRow, type RecruiterRow, type ReplyItem } from '@/lib/recruiterReport';
import { Users } from 'lucide-react';

type Report = { rows: RecruiterRow[]; detail: { days: DayRow[]; replyList: ReplyItem[] } | null; ownOnly: boolean };

function schoolId() {
  try { return localStorage.getItem('edcruiter_school_id') || ''; } catch { return ''; }
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const COLUMNS: { key: keyof RecruiterRow; label: string }[] = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'open', label: 'Open now' },
  { key: 'replies', label: 'WhatsApp replies' },
  { key: 'calls', label: 'Calls' },
  { key: 'notes', label: 'Notes' },
  { key: 'followUpsCreated', label: 'Follow-ups set' },
  { key: 'followUpsDone', label: 'Follow-ups done' },
  { key: 'followUpsOverdue', label: 'Overdue' },
  { key: 'shortlisted', label: 'Shortlisted' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'held', label: 'On hold' },
  { key: 'offers', label: 'Offers' },
];

export default function RecruitersPage() {
  const [period, setPeriod] = useState('7');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const query = (extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ period, ...extra });
    if (period === 'range') { if (from) q.set('from', from); if (to) q.set('to', to); }
    const sid = schoolId();
    if (sid) q.set('school_id', sid);
    return q.toString();
  };

  useEffect(() => {
    let off = false;
    setLoading(true);
    fetch(`/api/recruiters/report?${query(pick ? { recruiter: pick } : {})}`)
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => { if (off) return; if (!ok) setError(body.error || 'Could not load the report.'); else { setError(null); setData(body); } })
      .catch(() => { if (!off) setError('Could not load the report.'); })
      .finally(() => { if (!off) setLoading(false); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, from, to, pick]);

  const chosen = data?.rows.find((r) => r.id === pick);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recruiter report"
        description="What each recruiter did: candidates, WhatsApp replies, calls, notes, follow-ups and decisions."
        actions={<a href={`/api/recruiters/report?${query({ format: 'csv' })}`} className={buttonClass('secondary')}><Download className="w-4 h-4" /> Download CSV</a>}
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-bold text-slate-700">
            Period
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className={`${selectClass} block mt-1`}>
              <option value="today">Today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="all">All time</option>
              <option value="range">Pick dates</option>
            </select>
          </label>
          {period === 'range' && (
            <>
              <label className="text-xs font-bold text-slate-700">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-700">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputClass} mt-1`} /></label>
            </>
          )}
          {loading && <Loader2 className="w-4 h-4 animate-spin text-slate-400 mb-3" />}
        </div>
        <p className="text-xs text-slate-500 mt-3">
          Active time is an estimate worked out from what the person did (notes, messages, calls, decisions). Actions less than 30 minutes apart count as one stretch of work, with at least one minute for each. It is not a clock-in.
        </p>
      </Card>

      {error && <p className="text-sm text-rose-700">{error}</p>}

      {data && (data.rows.length === 0 ? (
        <Card><EmptyState Icon={Users} title="No recruiters yet" description="Add a recruiter (HR) on the Team page." /></Card>
      ) : (
        <Card padded={false}>
          <div className="p-5 sm:p-6 pb-0"><CardHeader title={data.ownOnly ? 'Your numbers' : 'Recruiter by recruiter'} description="Click a name to see the day-by-day activity." /></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2 font-semibold">Recruiter</th>
                  {COLUMNS.map((c) => <th key={c.key} className="px-3 py-2 font-semibold text-right whitespace-nowrap">{c.label}</th>)}
                  <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">First response</th>
                  <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">Active time (est.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.id} className={r.id === pick ? 'bg-indigo-50/50' : ''}>
                    <td className="px-4 py-2.5"><button type="button" onClick={() => setPick(r.id === pick ? null : r.id)} className="font-semibold text-indigo-700 hover:underline text-left">{r.name}</button></td>
                    {COLUMNS.map((c) => <td key={c.key} className={`px-3 py-2.5 text-right tabular-nums ${c.key === 'followUpsOverdue' && Number(r[c.key]) > 0 ? 'text-rose-700 font-semibold' : 'text-slate-800'}`}>{String(r[c.key])}</td>)}
                    <td className="px-3 py-2.5 text-right whitespace-nowrap text-slate-800">{formatMinutes(r.medianFirstResponseMin)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap text-slate-800">{formatMinutes(r.activeMinutes)} <span className="text-xs text-slate-400">on {r.activeDays} d</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      {pick && data?.detail && (
        <>
          <Card padded={false}>
            <div className="p-5 sm:p-6 pb-0"><CardHeader title={`${chosen?.name ?? 'Recruiter'}: day by day`} description="Most recent day first. Minutes are an estimate from activity." action={<Badge tone="slate">{data.detail.days.length} days</Badge>} /></div>
            {data.detail.days.length === 0 ? <p className="px-6 pb-6 text-sm text-slate-500">No activity in this period.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-2 font-semibold">Day</th><th className="px-3 py-2 text-right font-semibold">Active (est.)</th><th className="px-3 py-2 text-right font-semibold">Replies</th><th className="px-3 py-2 text-right font-semibold">WhatsApp sent</th><th className="px-3 py-2 text-right font-semibold">Calls</th><th className="px-3 py-2 text-right font-semibold">Notes</th><th className="px-3 py-2 text-right font-semibold">Decisions</th><th className="px-3 py-2 text-right font-semibold">Follow-ups done</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.detail.days.map((d) => (
                      <tr key={d.day}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{new Date(`${d.day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                        <td className="px-3 py-2.5 text-right">{formatMinutes(d.activeMinutes)}</td>
                        <td className="px-3 py-2.5 text-right">{d.replies}</td><td className="px-3 py-2.5 text-right">{d.messages}</td><td className="px-3 py-2.5 text-right">{d.calls}</td><td className="px-3 py-2.5 text-right">{d.notes}</td><td className="px-3 py-2.5 text-right">{d.decisions}</td><td className="px-3 py-2.5 text-right">{d.followUpsDone}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="WhatsApp replies" description="Messages sent to candidates who had written in first." />
            {data.detail.replyList.length === 0 ? <p className="text-sm text-slate-500">No replies in this period.</p> : (
              <ul className="divide-y divide-slate-100">
                {data.detail.replyList.slice(0, 200).map((r, i) => (
                  <li key={`${r.at}${i}`} className="py-2.5 text-sm">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      {r.candidateId ? <a href={`/admin/candidates/${r.candidateId}`} className="font-semibold text-indigo-700 hover:underline">{r.candidateName}</a> : <span className="font-semibold">{r.candidateName}</span>}
                      <span className="text-xs text-slate-500">replied {fmtTime(r.at)}{r.wroteAt ? `, they wrote ${fmtTime(r.wroteAt)}` : ''}</span>
                    </p>
                    {r.text && <p className="text-slate-600 mt-0.5 break-words">{r.text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
