'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight, Users } from 'lucide-react';
import { Card, CardHeader, EmptyState } from '@/components/admin/ui';
import { buildHiringDashboard } from '@/lib/hiringDashboard';
import type { ReportRange } from '@/lib/managementReport';
import type { Candidate, PublicVacancy } from '@/lib/types';
import HeadlineCards from './HeadlineCards';
import FunnelChart from './FunnelChart';
import BarList from './BarList';
import TrendChart from './TrendChart';
import { RANGE_OPTIONS } from './RangeTabs';

/**
 * The charts that tell the hiring story: headline numbers, the funnel with
 * drop-off, applications per week, and where candidates came from, which
 * subject, vacancy and campus they applied for. Read-only.
 */
export default function HiringInsights({
  candidates,
  jobs,
  range,
  loading,
  showHeadline = true,
  showRecruiterLink = false,
}: {
  candidates: Candidate[];
  jobs: PublicVacancy[];
  range: ReportRange;
  loading?: boolean;
  showHeadline?: boolean;
  showRecruiterLink?: boolean;
}) {
  const d = useMemo(() => buildHiringDashboard({ candidates, jobs, range }), [candidates, jobs, range]);
  const period = (RANGE_OPTIONS.find((r) => r.key === range)?.long ?? '').toLowerCase();

  return (
    <div className="space-y-6">
      {showHeadline && <HeadlineCards headline={d.headline} loading={loading} periodLabel={period} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Hiring funnel" description={`Of the ${d.total} who applied (${period}), how many reached each step.`} />
          {d.total === 0 ? (
            <EmptyState Icon={Users} title={loading ? 'Loading candidates…' : 'No candidates in this period'} description={loading ? undefined : 'Pick a longer period, or add candidates.'} />
          ) : (
            <FunnelChart steps={d.funnel} />
          )}
        </Card>

        <Card>
          <CardHeader title="Applications per week" description="New candidates each week." />
          <TrendChart points={d.trend} />
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <BarList title="By source" description="Where they came from." rows={d.bySource} />
        <BarList title="By subject" description="What they applied to teach." rows={d.bySubject} />
        <BarList title="By vacancy" description="The vacancy they applied through." rows={d.byVacancy} />
        <BarList title="By campus" description="The campus of that vacancy." rows={d.byCampus} />
      </div>

      {showRecruiterLink && (
        <Link href="/admin/recruiters" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 hover:border-indigo-300 transition-colors print:hidden">
          <span className="text-sm text-slate-700"><strong className="font-semibold text-slate-900">Recruiter-wise totals.</strong> See how many candidates each recruiter added and moved forward.</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700">Open recruiters <ArrowRight className="w-4 h-4" /></span>
        </Link>
      )}
    </div>
  );
}
