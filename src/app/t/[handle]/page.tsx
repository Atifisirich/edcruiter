/**
 * A teacher's profile page. Server rendered so it opens fast on a phone and,
 * when the teacher made it public, search engines can list it. Who sees what
 * is decided in lib/network/service.ts.
 */
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { cache } from 'react';
import { Award, BadgeCheck, Briefcase, GraduationCap, Languages, MapPin, PlayCircle, Sparkles } from 'lucide-react';
import { db } from '@/lib/db';
import { jobDates, videoEmbedUrl } from '@/lib/network/page';
import { viewPage, type PageView } from '@/lib/network/service';
import { getPageStore } from '@/lib/network/store';
import { getSessionUser } from '@/lib/session';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';

type Props = { params: Promise<{ handle: string }> };

const load = cache(async (handle: string): Promise<PageView | null> => {
  const pages = getPageStore();
  const teachers = getTeacherStore();
  if (!pages || !teachers || !/^[a-z0-9-]{3,40}$/i.test(handle)) return null;
  const staff = await getSessionUser();
  const school = !!(staff && db.getUserById(staff.sub));
  // teacherFromRequest reads only the cookie, which a page reads from next/headers.
  const jar = await cookies();
  const teacher = await teacherFromRequest({ cookies: jar } as unknown as NextRequest, teachers);
  return viewPage(pages, teachers, handle, { school, teacherId: teacher?.id ?? null });
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const view = await load(handle);
  if (!view) return { title: 'Teacher profile | Edcruiter', robots: { index: false } };
  const title = `${view.name}${view.headline ? ` – ${view.headline}` : ''} | Edcruiter`;
  const description = (view.about || [view.subjects.join(', '), view.location].filter(Boolean).join(' · ') || 'Teacher profile on Edcruiter.').slice(0, 160);
  return {
    title,
    description,
    robots: { index: view.visibility === 'public', follow: view.visibility === 'public' },
    openGraph: { title, description, type: 'profile' },
  };
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default async function TeacherPagePage({ params }: Props) {
  const { handle } = await params;
  const view = await load(handle);
  if (!view) notFound();
  const embed = view.demo_video_url ? videoEmbedUrl(view.demo_video_url) : null;
  const facts = [
    view.subjects.length > 0 && { label: 'Subjects', value: view.subjects.join(', ') },
    view.grades.length > 0 && { label: 'Grades', value: view.grades.join(', ') },
    view.boards.length > 0 && { label: 'Boards', value: view.boards.join(', ') },
    view.experience_band && { label: 'Experience', value: view.experience_band },
    view.qualification && { label: 'Highest qualification', value: view.qualification },
    view.expected_salary_monthly ? { label: 'Expected salary', value: `${rupees(view.expected_salary_monthly)} a month` } : null,
    view.notice_period && { label: 'Notice period', value: view.notice_period },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-5">
      {view.visibility !== 'public' && (
        <p className="text-sm text-slate-600 bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5">
          {view.visibility === 'hidden' ? 'Only you can see this page. Change who can see it in your account.' : 'Only schools signed in to Edcruiter can see this page.'}
        </p>
      )}

      <header className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col sm:flex-row gap-6 sm:items-center">
        <div className="w-28 h-28 rounded-full overflow-hidden bg-indigo-100 text-indigo-700 flex items-center justify-center text-4xl font-black shrink-0">
          {view.photo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={view.photo} alt={view.name} className="w-full h-full object-cover" />
            : view.name.trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 break-words">{view.name}</h1>
            {view.open_to_work && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">Open to work</span>
            )}
          </div>
          {view.headline && <p className="text-lg text-slate-700">{view.headline}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
            {view.location && <span className="inline-flex items-center gap-1.5"><MapPin className="w-4 h-4" />{view.location}</span>}
            {view.languages.length > 0 && <span className="inline-flex items-center gap-1.5"><Languages className="w-4 h-4" />{view.languages.join(', ')}</span>}
          </div>
          {view.badges.length > 0 && (
            <ul className="flex flex-wrap gap-2 pt-1" aria-label="Checked by Edcruiter">
              {view.badges.map((b) => (
                <li key={b.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold">
                  <BadgeCheck className="w-3.5 h-3.5" />{b.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      {(view.about || facts.length > 0) && (
        <Section title="About" Icon={Sparkles}>
          {view.about && <p className="text-slate-700 whitespace-pre-line">{view.about}</p>}
          {facts.length > 0 && (
            <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{f.label}</dt>
                  <dd className="text-slate-900">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Section>
      )}

      {view.demo_video_url && (
        <Section title="Demo lesson" Icon={PlayCircle}>
          {embed ? (
            <div className="aspect-video rounded-xl overflow-hidden bg-slate-900">
              <iframe src={embed} title={`Demo lesson by ${view.name}`} className="w-full h-full" allow="encrypted-media; picture-in-picture; fullscreen" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
            </div>
          ) : (
            <a href={view.demo_video_url} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-700 font-semibold underline">Watch the demo lesson</a>
          )}
        </Section>
      )}

      {view.experience.length > 0 && (
        <Section title="Experience" Icon={Briefcase}>
          <ol className="space-y-4">
            {view.experience.map((j) => (
              <li key={j.id} className="border-l-2 border-indigo-200 pl-4">
                <p className="font-semibold text-slate-900">{j.role || 'Teacher'}</p>
                <p className="text-slate-700">{[j.school, j.city].filter(Boolean).join(', ')}</p>
                {jobDates(j) && <p className="text-sm text-slate-500">{jobDates(j)}</p>}
                {j.about && <p className="mt-1 text-sm text-slate-600 whitespace-pre-line">{j.about}</p>}
              </li>
            ))}
          </ol>
        </Section>
      )}

      {view.education.length > 0 && (
        <Section title="Education" Icon={GraduationCap}>
          <ul className="space-y-3">
            {view.education.map((s) => (
              <li key={s.id}>
                <p className="font-semibold text-slate-900">{s.degree}</p>
                <p className="text-sm text-slate-600">{[s.institution, s.year, s.score].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {view.certificates.length > 0 && (
        <Section title="Certificates" Icon={Award}>
          <ul className="space-y-3">
            {view.certificates.map((c) => (
              <li key={c.id}>
                <p className="font-semibold text-slate-900">{c.name}</p>
                <p className="text-sm text-slate-600">{[c.issuer, c.year, c.score].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-400">Certificates are as the teacher entered them. Ask to see the original.</p>
        </Section>
      )}

      {view.skills.length > 0 && (
        <Section title="Skills" Icon={Sparkles}>
          <ul className="flex flex-wrap gap-2">
            {view.skills.map((s) => <li key={s} className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-sm">{s}</li>)}
          </ul>
        </Section>
      )}

      <footer className="text-center text-sm text-slate-500 pt-2">
        Teachers: <Link href="/teacher/account" className="text-indigo-700 font-semibold">make your own free profile on Edcruiter</Link>
      </footer>
    </div>
  );
}

function Section({ title, Icon, children }: { title: string; Icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
      <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 mb-4"><Icon className="w-5 h-5 text-indigo-600" />{title}</h2>
      {children}
    </section>
  );
}
