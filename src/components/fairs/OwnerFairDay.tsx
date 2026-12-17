'use client';

/** The platform owner's check-in desk and after-fair summary, with spreadsheet downloads. */

import React, { useCallback, useEffect, useState } from 'react';
import { buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { ErrorNote } from '@/components/teacherAccounts/parts';
import { fairApi } from './api';
import CheckinDesk from './CheckinDesk';

interface Desk { registered: number; checked_in: number; recent: { registration_id: string; name: string; at: string }[] }
interface Report {
  totals: {
    registered: number; checked_in: number; teachers_applied: number; applications: number; interviews_booked: number;
    interviewed: number; shortlisted: number; moved_to_candidates: number;
  };
  schools: {
    school_name: string; package_name: string; teachers: number; applications: number; checked_in: number; bookings: number;
    interviewed: number; shortlisted: number; maybe: number; not_selected: number; moved_to_candidates: number;
  }[];
}

export default function OwnerFairDay({ api, fairId }: { api: string; fairId: string }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const base = `${api}?id=${encodeURIComponent(fairId)}`;

  const load = useCallback(async () => {
    try {
      const [d, r] = await Promise.all([fairApi<Desk>(`${base}&part=checkin`), fairApi<Report>(`${base}&part=report`)]);
      setDesk(d);
      setReport(r);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const undo = async (registrationId: string) => {
    try {
      await fairApi(api, 'PATCH', { id: fairId, action: 'undo_checkin', registration_id: registrationId });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <CheckinDesk endpoint={api} method="PATCH" body={{ id: fairId }} onDone={() => void load()} />
      <Card className="space-y-4">
        <CardHeader
          title="Fair summary"
          description={desk ? `${desk.checked_in} of ${desk.registered} registered teachers have checked in.` : 'Loading…'}
          action={
            <span className="flex flex-wrap gap-2">
              <a href={`${base}&part=report_csv&file=schools`} className={buttonClass('secondary', 'sm')}>Schools (CSV)</a>
              <a href={`${base}&part=report_csv&file=teachers`} className={buttonClass('secondary', 'sm')}>Teachers (CSV)</a>
            </span>
          }
        />
        <ErrorNote>{error}</ErrorNote>
        {report && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ['Registered', report.totals.registered], ['Checked in', report.totals.checked_in], ['Teachers applied', report.totals.teachers_applied],
              ['Applications', report.totals.applications], ['Interviews booked', report.totals.interviews_booked], ['Interviewed', report.totals.interviewed],
              ['Shortlisted', report.totals.shortlisted], ['Added to Candidates', report.totals.moved_to_candidates],
            ] as [string, number][]).map(([label, n]) => (
              <div key={label} className="rounded-lg border border-slate-200 p-3">
                <dd className="text-2xl font-semibold text-slate-900">{n}</dd>
                <dt className="text-xs text-slate-600">{label}</dt>
              </div>
            ))}
          </dl>
        )}
        {report && report.schools.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-600">
                <tr>{['School', 'Applied', 'Checked in', 'Booked', 'Interviewed', 'Shortlisted', 'Maybe', 'Not selected', 'In Candidates'].map((h) => <th key={h} scope="col" className="py-1 pr-3 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.schools.map((s) => (
                  <tr key={s.school_name}>
                    <th scope="row" className="py-2 pr-3 font-semibold text-slate-900">{s.school_name}</th>
                    {[s.teachers, s.checked_in, s.bookings, s.interviewed, s.shortlisted, s.maybe, s.not_selected, s.moved_to_candidates].map((n, i) => <td key={i} className="py-2 pr-3 tabular-nums">{n}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {desk && desk.recent.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-slate-900">Checked in lately</p>
            <ul className="text-sm text-slate-700">
              {desk.recent.map((r) => (
                <li key={r.registration_id} className="flex items-center gap-3 py-0.5">
                  <span>{r.name}</span>
                  <button type="button" className="text-xs font-semibold text-indigo-600 hover:underline" onClick={() => void undo(r.registration_id)}>Undo</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </>
  );
}
