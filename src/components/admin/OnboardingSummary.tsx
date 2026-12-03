'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { useAdmin } from './adminContext';
import { Card, CardHeader, buttonClass } from './ui';
import type { OnboardingProgress, OnboardingStatus } from '@/lib/onboarding';
import type { CandidateOnboarding } from '@/lib/types';

interface Row { status: OnboardingStatus; onboarding: CandidateOnboarding | null; progress: OnboardingProgress }

/** Dashboard card: teachers being onboarded, steps that are late, and how many finished this month. */
export default function OnboardingSummary() {
  const { schoolId } = useAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ready, setReady] = useState(true);
  const [monthKey, setMonthKey] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const r = await fetch(`/api/onboarding?school_id=${encodeURIComponent(schoolId)}`);
      if (!r.ok || !live) return;
      const d = await r.json();
      if (!live) return;
      setMonthKey(new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7));
      setRows(d.teachers);
      setReady(d.template_ready);
    })();
    return () => { live = false; };
  }, [schoolId]);

  if (!rows) return null;
  const thisMonth = (iso?: string) => !!iso && new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 7) === monthKey;
  const inProgress = rows.filter((r) => r.status !== 'onboarded').length;
  const overdue = rows.reduce((n, r) => n + r.progress.overdue, 0);
  const onboarded = rows.filter((r) => r.status === 'onboarded' && thisMonth(r.onboarding?.completed_at)).length;

  return (
    <Card>
      <CardHeader
        title="Onboarding"
        description={ready ? 'Teachers who have joined' : 'No checklist yet'}
        action={<Link href={ready ? '/admin/onboarding' : '/admin/onboarding?tab=setup'} className={buttonClass('ghost', 'sm')}><ClipboardCheck className="w-4 h-4" /> {ready ? 'Open' : 'Set up'}</Link>}
      />
      <dl className="grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs text-slate-500">In progress</dt>
          <dd className="text-2xl font-bold text-slate-900">{inProgress}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Overdue steps</dt>
          <dd className={`text-2xl font-bold ${overdue > 0 ? 'text-rose-600' : 'text-slate-900'}`}>{overdue}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Onboarded this month</dt>
          <dd className="text-2xl font-bold text-emerald-700">{onboarded}</dd>
        </div>
      </dl>
    </Card>
  );
}
