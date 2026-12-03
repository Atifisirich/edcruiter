'use client';

/** Free short courses for teachers. Pass the quiz to get a certificate and a badge on your profile. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, GraduationCap } from 'lucide-react';
import { buttonClass, ProgressBar } from '@/components/admin/ui';
import { netApi } from '@/components/network/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';

interface Row { slug: string; title: string; summary: string; lessons: number; done: number; passed: boolean; certificate_id: string }

export default function CoursesPage() {
  const [data, setData] = useState<{ courses: Row[]; signed_in: boolean } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { netApi<{ courses: Row[]; signed_in: boolean }>('/api/network/courses').then(setData).catch((e) => setError(e.message)); }, []);

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-black text-slate-900">Courses for teachers</h1>
        <p className="text-slate-600">Short, free courses. Pass the quiz at the end to get a certificate and a badge on your Edcruiter profile.</p>
        {data && !data.signed_in && <p className="text-sm text-slate-600"><Link href="/teacher/account" className="text-indigo-700 font-semibold">Sign in</Link> to save your progress and get certificates.</p>}
      </header>
      {error && <ErrorNote>{error}</ErrorNote>}
      {data && data.courses.length === 0 && <p className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-600">The first courses are on their way.</p>}
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {data?.courses.map((c) => (
          <li key={c.slug} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">{c.passed ? <Award className="w-5 h-5" /> : <GraduationCap className="w-5 h-5" />}</span>
              <div className="min-w-0">
                <p className="font-bold text-slate-900">{c.title}</p>
                <p className="text-sm text-slate-600 line-clamp-3">{c.summary}</p>
              </div>
            </div>
            <p className="text-xs text-slate-500">{c.lessons} lesson{c.lessons === 1 ? '' : 's'} and a quiz</p>
            {c.done > 0 && !c.passed && <ProgressBar percent={Math.round((c.done / Math.max(1, c.lessons)) * 100)} />}
            <div className="mt-auto flex gap-2">
              <Link href={`/courses/${c.slug}`} className={buttonClass(c.passed ? 'secondary' : 'primary', 'sm')}>{c.passed ? 'Open again' : c.done > 0 ? 'Continue' : 'Start'}</Link>
              {c.passed && <Link href={`/certificates/${c.certificate_id}`} className={buttonClass('secondary', 'sm')}>Certificate</Link>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
