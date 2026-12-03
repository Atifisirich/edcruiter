'use client';

/** Pieces shared by the Jobs tab and the feed's job cards. */

import React from 'react';
import { netApi } from './api';

export interface TeacherJob {
  id: string; title: string; subject: string; segment: string; board: string; location: string; salary: string;
  posted: string; posted_date: string; openings: number; school: { id: string; name: string; logo: string }; promoted: boolean; saved: boolean;
}
export function SchoolLogo({ school, size = 'w-12 h-12' }: { school: TeacherJob['school']; size?: string }) {
  return (
    <span className={`${size} rounded-md border border-slate-200 bg-slate-50 text-slate-500 font-bold flex items-center justify-center overflow-hidden shrink-0`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {school.logo ? <img src={school.logo} alt="" className="w-full h-full object-contain" /> : school.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Opening a promoted job counts a click for the school. */
export function openedJob(job: TeacherJob) {
  if (job.promoted) void netApi('/api/network/jobs', 'POST', { action: 'clicked', job_id: job.id }).catch(() => undefined);
}

