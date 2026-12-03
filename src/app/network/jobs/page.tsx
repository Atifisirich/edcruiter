'use client';

/** Jobs inside the teacher network: promoted jobs, jobs that suit you, search, and saved jobs. */

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Bookmark, BookmarkCheck, Briefcase, MapPin, Search, Sparkles } from 'lucide-react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { netApi, NetApiError } from '@/components/network/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';
import { openedJob, SchoolLogo, type TeacherJob } from '@/components/network/jobsUi';

interface Jobs { promoted: TeacherJob[]; for_you: TeacherJob[]; results: TeacherJob[]; total_open: number; saved_count: number; has_profile: boolean }

export default function JobsPage() {
  return <Suspense fallback={null}><JobsInner /></Suspense>;
}

function JobsInner() {
  const params = useSearchParams();
  const router = useRouter();
  const savedOnly = params.get('saved') === '1';
  const [form, setForm] = useState({ q: params.get('q') ?? '', subject: params.get('subject') ?? '', city: params.get('city') ?? '' });
  const [data, setData] = useState<Jobs | null>(null);
  const [error, setError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const key = params.toString();

  useEffect(() => {
    let alive = true;
    netApi<Jobs>(`/api/network/jobs?${key}`)
      .then((d) => { if (alive) { setData(d); setError(''); } })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof NetApiError && e.status === 401) setSignedOut(true);
        else setError(e.message);
      });
    return () => { alive = false; };
  }, [key]);

  const go = (next: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries(next).filter(([, v]) => v.trim()));
    router.push(`/network/jobs${p.size ? `?${p}` : ''}`);
  };

  const toggleSave = useCallback(async (job: TeacherJob) => {
    try {
      const r = await netApi<{ saved: boolean }>('/api/network/jobs', 'POST', { action: 'save', job_id: job.id, on: !job.saved });
      const mark = (l: TeacherJob[]) => l.map((j) => (j.id === job.id ? { ...j, saved: r.saved } : j));
      setData((d) => d && {
        ...d, promoted: mark(d.promoted), for_you: mark(d.for_you), results: savedOnly && !r.saved ? d.results.filter((j) => j.id !== job.id) : mark(d.results),
        saved_count: d.saved_count + (r.saved ? 1 : -1),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [savedOnly]);

  if (signedOut) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-black text-slate-900">Teaching jobs for you</h1>
        <p className="text-slate-600">Sign in to see jobs that suit your subjects and city, and save jobs for later.</p>
        <Link href="/teacher/account" className={buttonClass('primary')}>Sign in or join free</Link>
        <p className="text-sm"><Link href="/jobs" className="text-indigo-700 font-semibold">Browse all jobs without signing in</Link></p>
      </div>
    );
  }

  const filtering = !!(params.get('q') || params.get('subject') || params.get('city'));

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-6 grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5">
      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <SideLink href="/network/jobs" active={!savedOnly} Icon={Briefcase}>All jobs{data ? ` (${data.total_open})` : ''}</SideLink>
          <SideLink href="/network/jobs?saved=1" active={savedOnly} Icon={Bookmark}>Saved jobs{data ? ` (${data.saved_count})` : ''}</SideLink>
        </div>
        <p className="text-xs text-slate-500 px-1">
          Get new jobs by email or WhatsApp: follow schools and set your subjects in <Link href="/teacher/account" className="text-indigo-700 font-semibold">job alerts</Link>.
        </p>
      </aside>

      <main className="space-y-4 min-w-0">
        {!savedOnly && (
          <form
            className="bg-white border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2"
            onSubmit={(e) => { e.preventDefault(); go(form); }}
          >
            <input className={inputClass} placeholder="Job title or school" aria-label="Job title or school" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} />
            <input className={inputClass} placeholder="Subject" aria-label="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
            <input className={inputClass} placeholder="City" aria-label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            <button type="submit" className={buttonClass('primary')}><Search className="w-4 h-4" /> Search</button>
          </form>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-xl bg-slate-100 animate-pulse" />)}</div>
        ) : savedOnly ? (
          <Section title="Saved jobs" empty="No saved jobs yet. Tap the bookmark on a job to keep it here.">
            {data.results.map((j) => <JobRow key={j.id} job={j} onSave={toggleSave} />)}
          </Section>
        ) : (
          <>
            {data.promoted.length > 0 && (
              <Section title="Promoted jobs">
                {data.promoted.map((j) => <JobRow key={j.id} job={j} onSave={toggleSave} />)}
              </Section>
            )}
            {!filtering && (
              <Section
                title="Jobs for you"
                sub={data.has_profile ? 'Based on your subjects, city and the schools you follow.' : undefined}
                empty={data.has_profile ? 'No open jobs match your subjects and city right now.' : <>Add your subjects and city to <Link href="/teacher/account" className="text-indigo-700 font-semibold">your profile</Link> to see jobs that suit you here.</>}
              >
                {data.for_you.map((j) => <JobRow key={j.id} job={j} onSave={toggleSave} />)}
              </Section>
            )}
            <Section title={filtering ? `${data.results.length} job${data.results.length === 1 ? '' : 's'} found` : 'All open jobs'} empty="No jobs match. Try fewer words, or another city.">
              {data.results.map((j) => <JobRow key={j.id} job={j} onSave={toggleSave} />)}
            </Section>
          </>
        )}
      </main>
    </div>
  );
}

function SideLink({ href, active, Icon, children }: { href: string; active: boolean; Icon: typeof Briefcase; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 px-4 py-3 text-sm font-semibold border-l-4 ${active ? 'border-indigo-600 bg-indigo-50/50 text-slate-900' : 'border-transparent text-slate-600 hover:bg-slate-50'}`}>
      <Icon className="w-4 h-4" /> {children}
    </Link>
  );
}

function Section({ title, sub, empty, children }: { title: string; sub?: string; empty?: React.ReactNode; children: React.ReactNode[] }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <header className="px-4 pt-4 pb-2">
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </header>
      {children.length > 0 ? <ul className="divide-y divide-slate-100">{children}</ul> : <p className="px-4 pb-5 pt-1 text-sm text-slate-600">{empty}</p>}
    </section>
  );
}

function JobRow({ job, onSave }: { job: TeacherJob; onSave: (j: TeacherJob) => void }) {
  return (
    <li className="flex gap-3 px-4 py-3 hover:bg-slate-50/70">
      <SchoolLogo school={job.school} />
      <div className="min-w-0 flex-1">
        <Link href={`/jobs/${job.id}`} onClick={() => openedJob(job)} className="font-semibold text-indigo-700 hover:underline">{job.title}</Link>
        <p className="text-sm text-slate-800"><Link href={`/schools/${job.school.id}`} className="hover:underline">{job.school.name}</Link></p>
        <p className="text-sm text-slate-500 flex flex-wrap items-center gap-x-2">
          {job.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{job.location}</span>}
          {job.salary && <span>{job.salary}</span>}
        </p>
        <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2">
          {job.promoted ? <span className="inline-flex items-center gap-1 font-semibold text-slate-600"><Sparkles className="w-3 h-3" /> Promoted</span> : <span>{job.posted}</span>}
          {job.openings > 1 && <span>· {job.openings} openings</span>}
          {[job.subject, job.board].filter(Boolean).length > 0 && <span>· {[job.subject, job.board].filter(Boolean).join(' · ')}</span>}
        </p>
      </div>
      <button type="button" onClick={() => onSave(job)} aria-pressed={job.saved} aria-label={job.saved ? 'Remove from saved jobs' : 'Save job'} className="self-start p-2 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900">
        {job.saved ? <BookmarkCheck className="w-5 h-5 text-indigo-700" /> : <Bookmark className="w-5 h-5" />}
      </button>
    </li>
  );
}
