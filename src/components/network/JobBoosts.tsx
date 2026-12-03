'use client';

/** For school staff: boost open jobs into teachers' feeds for 7 days, and see how each boost does. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Rocket, Square } from 'lucide-react';
import { buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { useAdmin } from '@/components/admin/adminContext';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import { netApi } from './api';

interface Row { job_id: string; title: string; location: string; open: boolean; boost: { active: boolean; ends_at: string; views: number; clicks: number } | null }
interface Boosts { rows: Row[]; active: number; max: number; days: number }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function JobBoosts() {
  const { schoolId } = useAdmin();
  const url = `/api/network/boosts?school_id=${schoolId}`;
  const [data, setData] = useState<Boosts | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    let alive = true;
    netApi<Boosts>(url).then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [url]);

  const act = async (action: 'boost' | 'stop', row: Row) => {
    setBusy(row.job_id);
    setError('');
    setOk('');
    try {
      setData(await netApi<Boosts>(url, 'POST', { action, job_id: row.job_id }));
      setOk(action === 'boost' ? `"${row.title}" is boosted. Teachers who suit it see it first in their feed and in Jobs.` : `Stopped boosting "${row.title}".`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const open = data?.rows.filter((r) => r.open || r.boost?.active) ?? [];

  return (
    <Card>
      <CardHeader
        title="Boost a job to teachers"
        description={data
          ? `A boosted job shows as a promoted post in teachers' feeds and at the top of their Jobs tab for ${data.days} days, to teachers whose subject and city match first. ${data.active} of ${data.max} boosts running.`
          : 'Show a job as a promoted post in teachers’ feeds.'}
      />
      <div className="space-y-3">
        {error && <ErrorNote>{error}</ErrorNote>}
        {ok && <OkNote>{ok}</OkNote>}
        {!data ? (
          !error && <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
        ) : open.length === 0 ? (
          <p className="text-sm text-slate-600">Post a vacancy first, then boost it here.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {open.map((r) => (
              <li key={r.job_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/jobs/${r.job_id}`} target="_blank" className="font-semibold text-slate-900 hover:text-indigo-700">{r.title}</Link>
                  <p className="text-xs text-slate-500">
                    {r.location}
                    {r.boost && ` · ${r.boost.views} shown · ${r.boost.clicks} opened`}
                    {r.boost?.active && ` · boosted until ${day(r.boost.ends_at)}`}
                  </p>
                </div>
                {r.boost?.active ? (
                  <button type="button" disabled={!!busy} onClick={() => act('stop', r)} className={buttonClass('secondary', 'sm')}>
                    {busy === r.job_id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-3.5 h-3.5" />} Stop boost
                  </button>
                ) : (
                  <button type="button" disabled={!!busy || data.active >= data.max} onClick={() => act('boost', r)} className={buttonClass('primary', 'sm')}>
                    {busy === r.job_id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />} Boost {data.days} days
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
