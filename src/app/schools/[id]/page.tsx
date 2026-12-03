/** A school's public page: what it wrote, its campuses, its open jobs, and a follow button. */
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { cache } from 'react';
import { Briefcase, Building2, CheckCircle2, ExternalLink, IndianRupee, MapPin, MessageSquare, Megaphone, Users } from 'lucide-react';
import { schoolPosts } from '@/lib/network/community';
import FollowButton from '@/components/network/FollowButton';
import { getNetworkStore } from '@/lib/network/records';
import { schoolView } from '@/lib/network/schools';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  const net = getNetworkStore();
  const teachers = getTeacherStore();
  if (!net || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
  const jar = await cookies();
  const teacher = teachers ? await teacherFromRequest({ cookies: jar } as unknown as NextRequest, teachers) : null;
  const view = await schoolView(net, id, teacher?.id ?? null);
  return view ? { view, signedIn: !!teacher, posts: await schoolPosts(net, id, 5) } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const data = await load(id);
  if (!data) return { title: 'School | Edcruiter', robots: { index: false } };
  const { view } = data;
  const description = (view.tagline || view.about || `Teaching jobs at ${view.name}.`).slice(0, 160);
  return { title: `${view.name}: teaching jobs | Edcruiter`, description, openGraph: { title: view.name, description } };
}

export default async function SchoolPage({ params }: Props) {
  const { id } = await params;
  const data = await load(id);
  if (!data) notFound();
  const { view, signedIn, posts } = data;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-5">
      <header className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col sm:flex-row gap-6 sm:items-center">
        <div className="w-24 h-24 rounded-2xl bg-indigo-50 flex items-center justify-center overflow-hidden shrink-0">
          {view.logo_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={view.logo_url} alt={`${view.name} logo`} className="w-full h-full object-contain" />
            : <Building2 className="w-10 h-10 text-indigo-600" />}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 break-words">{view.name}</h1>
          {view.tagline && <p className="text-lg text-slate-700">{view.tagline}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
            {view.board && <span>{view.board}</span>}
            <span className="inline-flex items-center gap-1"><Users className="w-4 h-4" />{view.followers} follower{view.followers === 1 ? '' : 's'}</span>
            {view.website && (
              <a href={view.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                Website <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <FollowButton schoolId={view.id} initial={!!view.following} signedIn={signedIn} />
          {signedIn && (
            <Link href={`/messages?school=${encodeURIComponent(view.id)}&name=${encodeURIComponent(view.name)}`} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold hover:bg-slate-50">
              <MessageSquare className="w-4 h-4" /> Message
            </Link>
          )}
        </div>
      </header>

      {view.photos.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {view.photos.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={p} alt={`${view.name} photo ${i + 1}`} className="w-full aspect-square object-cover rounded-xl border border-slate-200" />
          ))}
        </div>
      )}

      <Section title={`Open jobs (${view.jobs.length})`} Icon={Briefcase}>
        {view.jobs.length === 0 ? (
          <p className="text-slate-600">No open jobs right now. Follow the school to hear when it posts one.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {view.jobs.map((j) => (
              <li key={j.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{j.title}</p>
                  <p className="text-sm text-slate-500">{[j.subject, j.segment, j.location, j.salary_range].filter(Boolean).join(' · ')}</p>
                </div>
                <Link href={`/jobs/${j.id}`} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700">View and apply</Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {posts.length > 0 && (
        <Section title="Updates" Icon={Megaphone}>
          <ul className="space-y-4">
            {posts.map((p) => (
              <li key={p.id} className="border-l-2 border-indigo-200 pl-4">
                <p className="text-slate-700 whitespace-pre-line break-words">{p.text}</p>
                {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="text-sm text-indigo-700 font-semibold break-all">{p.link}</a>}
                <p className="text-xs text-slate-400 mt-1">{new Date(p.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {view.about && (
        <Section title="About the school" Icon={Building2}>
          <p className="text-slate-700 whitespace-pre-line">{view.about}</p>
        </Section>
      )}

      {view.why_join.length > 0 && (
        <Section title="Why teachers join us" Icon={CheckCircle2}>
          <ul className="space-y-2">
            {view.why_join.map((w) => <li key={w} className="flex gap-2 text-slate-700"><CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />{w}</li>)}
          </ul>
        </Section>
      )}

      {view.salary_note && (
        <Section title="Pay" Icon={IndianRupee}>
          <p className="text-slate-700">{view.salary_note}</p>
        </Section>
      )}

      {view.campuses.length > 0 && (
        <Section title="Campuses" Icon={MapPin}>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {view.campuses.map((c, i) => <li key={i} className="text-slate-700"><span className="font-semibold">{c.name}</span>{c.location ? `, ${c.location}` : ''}</li>)}
          </ul>
        </Section>
      )}

      <p className="text-center text-sm text-slate-500"><Link href="/schools" className="text-indigo-700 font-semibold">All schools</Link></p>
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
