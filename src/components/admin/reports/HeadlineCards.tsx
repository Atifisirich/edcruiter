import React from 'react';
import Link from 'next/link';
import { Briefcase, CheckCircle2, FileSignature, Hourglass, Timer, UserCheck, Users } from 'lucide-react';
import type { Headline } from '@/lib/hiringDashboard';

interface Card {
  key: string;
  label: string;
  value: string;
  hint: string;
  Icon: typeof Users;
  href?: string;
}

/** The six numbers a manager reads first. */
export default function HeadlineCards({ headline, loading, periodLabel }: { headline: Headline; loading?: boolean; periodLabel: string }) {
  const v = (n: number) => (loading ? '–' : n.toLocaleString('en-IN'));
  const cards: Card[] = [
    { key: 'vacancies', label: 'Open vacancies', value: v(headline.openVacancies), hint: `${headline.openPlaces} ${headline.openPlaces === 1 ? 'place' : 'places'} to fill`, Icon: Briefcase, href: '/admin/jobs' },
    { key: 'pipeline', label: 'In the pipeline', value: v(headline.inPipeline), hint: `Still being considered, ${periodLabel}`, Icon: Hourglass, href: '/admin/candidates' },
    { key: 'shortlisted', label: 'Shortlisted', value: v(headline.shortlisted), hint: 'Includes selected and joined', Icon: UserCheck, href: '/admin/candidates?tab=shortlisted' },
    { key: 'offers', label: 'Offers sent', value: v(headline.offers), hint: 'Offer letters sent', Icon: FileSignature, href: '/admin/candidates?tab=selected' },
    { key: 'joined', label: 'Joined', value: v(headline.joined), hint: 'Came and joined the school', Icon: CheckCircle2, href: '/admin/candidates?tab=selected' },
    {
      key: 'time',
      label: 'Time to hire',
      value: loading ? '–' : headline.avgDaysToHire === null ? '—' : `${headline.avgDaysToHire} ${headline.avgDaysToHire === 1 ? 'day' : 'days'}`,
      hint: headline.avgDaysToHire === null ? 'Shows once someone joins' : 'Average, applied to joined',
      Icon: Timer,
    },
  ];
  return (
    <ul aria-label="Key numbers" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
      {cards.map((c) => {
        const body = (
          <>
            <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><c.Icon className="w-4 h-4" aria-hidden="true" /></span>
              {c.label}
            </span>
            <span className="mt-3 block text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 tabular-nums">{c.value}</span>
            <span className="mt-1 block text-xs text-slate-500 leading-snug">{c.hint}</span>
          </>
        );
        const cls = 'block h-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs';
        return (
          <li key={c.key}>
            {c.href ? <Link href={c.href} className={`${cls} hover:border-indigo-300 transition-colors`}>{body}</Link> : <div className={cls}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
