'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { PageHeader } from '@/components/admin/ui';
import JobBoosts from '@/components/network/JobBoosts';
import { isHiringTeam } from '@/lib/permissions';

export default function BoostJobsPage() {
  const { user } = useAdmin();
  const allowed = !user || isHiringTeam(user.role);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Boost jobs on Edcruiter"
        description="Show an open vacancy to teachers on Edcruiter and see how each boost does."
        actions={
          <Link href="/admin/jobs" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="w-4 h-4" /> Back to vacancies
          </Link>
        }
      />
      {allowed ? <JobBoosts /> : <p className="text-sm text-slate-600">Only HR and the school admin can boost jobs.</p>}
    </div>
  );
}
