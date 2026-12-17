/** A school's public page: what it wrote, its campuses, its open jobs, and a follow button. */
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { cache } from 'react';
import { MessageSquare } from 'lucide-react';
import SchoolProfile from '@/components/school/SchoolProfile';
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

  const actions = (
    <>
      <FollowButton schoolId={view.id} initial={!!view.following} signedIn={signedIn} />
      {signedIn && (
        <Link href={`/messages?school=${encodeURIComponent(view.id)}&name=${encodeURIComponent(view.name)}`} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-sm font-bold hover:bg-slate-50">
          <MessageSquare className="w-4 h-4" aria-hidden="true" /> Message
        </Link>
      )}
    </>
  );

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-10 space-y-5">
      <SchoolProfile view={view} posts={posts} actions={actions} />
      <p className="text-center text-sm text-slate-500"><Link href="/schools" className="text-indigo-700 font-semibold">All schools</Link></p>
    </div>
  );
}
