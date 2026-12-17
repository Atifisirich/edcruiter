'use client';

/** A school's fair at a glance: the numbers, the check-in desk, and the follow-up after the fair. */

import React, { useState } from 'react';
import { buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import type { Tally } from '@/lib/fairs/report';
import { fairApi } from './api';
import CheckinDesk from './CheckinDesk';

interface FollowUpResult { moved: number; already: number; sent: number; skipped: { name: string; why: string }[] }

export default function SchoolFairDashboard({ stats, url, fairId, contactsVisible, live, reload }: {
  stats: Tally; url: string; fairId: string; contactsVisible: boolean; live: boolean; reload: () => Promise<void> | void;
}) {
  const [picks, setPicks] = useState({ shortlisted: true, maybe: true });
  const [sendTest, setSendTest] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FollowUpResult | null>(null);
  const tiles: [string, number][] = [
    ['Teachers applied', stats.teachers], ['Checked in', stats.checked_in], ['Interviewed', stats.interviewed],
    ['Shortlisted', stats.shortlisted], ['Maybe', stats.maybe], ['Not selected', stats.not_selected],
    ['In your Candidates', stats.moved_to_candidates],
  ];
  const decisions = (['shortlisted', 'maybe'] as const).filter((d) => picks[d]);
  const waiting = (picks.shortlisted ? stats.shortlisted : 0) + (picks.maybe ? stats.maybe : 0);

  const followUp = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fairApi<{ result: FollowUpResult }>(url, 'POST', { id: fairId, action: 'followup', decisions, send_test: sendTest });
      setResult(r.result);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card className="space-y-4">
        <CardHeader title="Your fair at a glance" description="Counts of the teachers who applied to your booth." action={
          <a href={`${url}&id=${encodeURIComponent(fairId)}&part=report_csv`} className={buttonClass('secondary', 'sm')}>Download results (CSV)</a>
        } />
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map(([label, n]) => (
            <div key={label} className="rounded-lg border border-slate-200 p-3">
              <dd className="text-2xl font-semibold text-slate-900">{n}</dd>
              <dt className="text-xs text-slate-600">{label}</dt>
            </div>
          ))}
        </dl>
      </Card>

      {live && <CheckinDesk endpoint={url} method="POST" body={{ id: fairId }} onDone={() => void reload()} />}

      <Card className="space-y-3">
        <CardHeader title="After the fair" description="Add the teachers you liked to your Candidates and send them the test link, in one click. Nobody is added twice." />
        <ErrorNote>{error}</ErrorNote>
        {!contactsVisible && <p className="text-sm text-amber-800">The time to follow up on this fair has ended.</p>}
        <div className="flex flex-wrap gap-4 text-sm text-slate-800">
          <label className="flex items-center gap-2"><input type="checkbox" checked={picks.shortlisted} onChange={(e) => setPicks({ ...picks, shortlisted: e.target.checked })} /> Shortlisted ({stats.shortlisted})</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={picks.maybe} onChange={(e) => setPicks({ ...picks, maybe: e.target.checked })} /> Maybe ({stats.maybe})</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={sendTest} onChange={(e) => setSendTest(e.target.checked)} /> Send the test link</label>
        </div>
        <button type="button" disabled={busy || !contactsVisible || !decisions.length || waiting === 0} onClick={() => void followUp()} className={buttonClass('primary')}>
          {busy ? 'Adding…' : `Add to Candidates${waiting ? ` (${waiting})` : ''}`}
        </button>
        {result && (
          <div className="space-y-1 text-sm" aria-live="polite">
            <OkNote>{`${result.moved} added to Candidates${result.already ? `, ${result.already} already there` : ''}${sendTest ? `, ${result.sent} test links sent` : ''}.`}</OkNote>
            {result.skipped.map((s) => <p key={s.name + s.why} className="text-amber-800">{s.name}: {s.why}</p>)}
          </div>
        )}
      </Card>
    </>
  );
}
