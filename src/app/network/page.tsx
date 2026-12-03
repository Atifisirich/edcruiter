'use client';

/** The teacher community: a feed of posts, and groups by subject, level, board and city. Signed-in teachers only. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bookmark, Briefcase, Flag, Link2, Loader2, MapPin, MessageCircle, Send, Sparkles, ThumbsUp, Trash2, UserPlus, Users } from 'lucide-react';
import { openedJob, SchoolLogo, type TeacherJob } from '@/components/network/jobsUi';
import { buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import { netApi, NetApiError, timeAgo } from '@/components/network/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';

interface Author { name: string; handle: string | null; photo: string; headline: string; school_id?: string }
interface Group { id: string; name: string; type: string }
interface Post {
  id: string; group: Group | null; author: Author; mine: boolean; text: string; link: string; created_at: string;
  helpful: number; i_found_helpful: boolean; comments: { id: string; author: Author; mine: boolean; text: string; created_at: string }[];
}
interface Person { teacher_id: string; name: string; handle: string | null; photo: string; headline: string }
interface Feed {
  posts: Post[]; more: boolean; groups: Group[]; my_groups: string[]; suggested: string[];
  me: { name: string; handle: string | null; verified: boolean; photo?: string; headline?: string; location?: string };
  promoted?: TeacherJob | null; jobs_for_you?: TeacherJob[]; people?: Person[];
}

const TYPE_LABEL: Record<string, string> = { subject: 'Subjects', level: 'School level', board: 'Boards', city: 'Cities', topic: 'Topics' };

export default function NetworkPage() {
  const [group, setGroup] = useState('');
  const [data, setData] = useState<Feed | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (g: string) => {
    try {
      setData(await netApi<Feed>(`/api/network/feed?group=${encodeURIComponent(g)}`));
    } catch (e) {
      if (e instanceof NetApiError && e.status === 401) setSignedOut(true);
      else setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    netApi<Feed>(`/api/network/feed?group=${encodeURIComponent(group)}`)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof NetApiError && e.status === 401) setSignedOut(true);
        else setError((e as Error).message);
      });
    return () => { cancelled = true; };
  }, [group]);

  if (signedOut) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-black text-slate-900">The teacher community</h1>
        <p className="text-slate-600">Ask questions, share what works in your classroom, and join groups of teachers in your subject and city.</p>
        <Link href="/teacher/account" className={buttonClass('primary')}>Sign in or make a free account</Link>
      </div>
    );
  }
  if (!data) return <div className="max-w-5xl mx-auto px-4 py-10">{error ? <ErrorNote>{error}</ErrorNote> : <p className="text-slate-500">Loading…</p>}</div>;

  const byId = new Map(data.groups.map((g) => [g.id, g]));
  const current = group ? byId.get(group) : null;
  const member = group ? data.my_groups.includes(group) : false;

  const act = async (body: Record<string, unknown>) => {
    setError('');
    try {
      await netApi('/api/network/feed', 'POST', body);
      await load(group);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const more = async () => {
    const last = data.posts[data.posts.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const next = await netApi<Feed>(`/api/network/feed?group=${encodeURIComponent(group)}&before=${encodeURIComponent(last.created_at)}`);
      setData({ ...data, posts: [...data.posts, ...next.posts], more: next.more });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-6 grid grid-cols-1 md:grid-cols-[225px_1fr] xl:grid-cols-[225px_1fr_300px] gap-5">
      <aside className="space-y-3 md:sticky md:top-20 md:self-start">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="h-14 bg-gradient-to-r from-indigo-500 via-indigo-400 to-sky-400" />
          <div className="px-4 pb-4 -mt-8 space-y-1">
            <div className="w-16 h-16 rounded-full border-2 border-white bg-indigo-100 text-indigo-700 text-2xl font-bold flex items-center justify-center overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {data.me.photo ? <img src={data.me.photo} alt="" className="w-full h-full object-cover" /> : data.me.name.charAt(0).toUpperCase()}
            </div>
            <p className="font-bold text-slate-900 pt-1">{data.me.handle ? <Link href={`/t/${data.me.handle}`} className="hover:underline">{data.me.name}</Link> : data.me.name}</p>
            {data.me.headline && <p className="text-xs text-slate-600">{data.me.headline}</p>}
            {data.me.location && <p className="text-xs text-slate-500">{data.me.location}</p>}
          </div>
          <div className="border-t border-slate-100 text-xs">
            {data.me.handle
              ? <Link href={`/t/${data.me.handle}`} className="block px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">View my profile</Link>
              : <Link href="/teacher/account" className="block px-4 py-2.5 font-semibold text-indigo-700 hover:bg-slate-50">Make your profile page visible</Link>}
            <Link href="/network/jobs?saved=1" className="flex items-center gap-2 px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50 border-t border-slate-100"><Bookmark className="w-3.5 h-3.5" /> Saved jobs</Link>
          </div>
        </div>
        <nav aria-label="Groups" className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
          <button type="button" onClick={() => { setGroup(''); setError(''); }} className={`w-full text-left text-sm px-2 py-1.5 rounded-lg ${!group ? 'bg-indigo-50 text-indigo-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>Everything</button>
          {data.my_groups.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 px-2 mb-1">My groups</p>
              {data.my_groups.map((id) => byId.get(id) && (
                <button key={id} type="button" onClick={() => setGroup(id)} className={`w-full text-left text-sm px-2 py-1.5 rounded-lg ${group === id ? 'bg-indigo-50 text-indigo-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>{byId.get(id)!.name}</button>
              ))}
            </div>
          )}
          {data.suggested.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 px-2 mb-1">Suggested for you</p>
              {data.suggested.map((id) => (
                <button key={id} type="button" onClick={() => setGroup(id)} className="w-full text-left text-sm px-2 py-1.5 rounded-lg text-slate-700 hover:bg-slate-50">{byId.get(id)?.name}</button>
              ))}
            </div>
          )}
          <label className="block px-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">All groups</span>
            <select className={`${selectClass} w-full mt-1`} value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">Choose a group</option>
              {Object.entries(TYPE_LABEL).map(([type, label]) => (
                <optgroup key={type} label={label}>
                  {data.groups.filter((g) => g.type === type).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        </nav>
        <p className="text-xs text-slate-500 px-1">Be kind and helpful. No selling, no phone numbers in posts. <Link href="/courses" className="text-indigo-700 font-semibold">Free courses</Link></p>
      </aside>

      <main className="space-y-4 min-w-0">
        <div className={current ? 'bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3' : 'sr-only'}>
          <h1 className="text-xl font-bold text-slate-900">{current ? current.name : 'Home feed'}</h1>
          {current && (
            <button type="button" className={buttonClass(member ? 'secondary' : 'primary', 'sm')} onClick={() => act({ action: member ? 'leave' : 'join', group })}>
              <Users className="w-4 h-4" /> {member ? 'Leave group' : 'Join group'}
            </button>
          )}
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data.me.verified && <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5">Confirm your email to post and comment. <Link href="/teacher/account" className="font-semibold underline">Send the link again</Link></p>}
        <Composer group={group} groupName={current?.name ?? ''} onPost={(text, link) => act({ action: 'post', text, link, group })} />
        {data.posts.length === 0 && <p className="bg-white border border-slate-200 rounded-xl p-8 text-center text-slate-600">No posts yet. Ask a question or share something that worked in your class.</p>}
        {data.posts.map((p, i) => (
          <React.Fragment key={p.id}>
            <PostCard post={p} showGroup={!group} act={act} />
            {i === Math.min(1, data.posts.length - 1) && data.promoted && <PromotedJob job={data.promoted} />}
          </React.Fragment>
        ))}
        {data.posts.length === 0 && data.promoted && <PromotedJob job={data.promoted} />}
        {data.more && (
          <button type="button" className={`${buttonClass('secondary')} w-full`} onClick={more} disabled={loadingMore}>
            {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />} Older posts
          </button>
        )}
      </main>

      <aside className="hidden xl:block space-y-3 sticky top-20 self-start">
        <SideBox title="Jobs for you" more={{ href: '/network/jobs', label: 'See all jobs' }}>
          {(data.jobs_for_you ?? []).length === 0
            ? <p className="text-sm text-slate-500 px-4 pb-3">No open jobs right now.</p>
            : (data.jobs_for_you ?? []).map((j) => (
              <Link key={j.id} href={`/jobs/${j.id}`} className="flex gap-3 px-4 py-2.5 hover:bg-slate-50">
                <SchoolLogo school={j.school} size="w-10 h-10 text-sm" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 truncate">{j.title}</span>
                  <span className="block text-xs text-slate-600 truncate">{j.school.name}</span>
                  <span className="block text-xs text-slate-500 truncate">{j.location}</span>
                </span>
              </Link>
            ))}
        </SideBox>
        {(data.people ?? []).length > 0 && (
          <SideBox title="People you may know" more={{ href: '/people?tab=find', label: 'Find teachers' }}>
            {(data.people ?? []).map((p) => (
              <div key={p.teacher_id} className="flex gap-3 px-4 py-2.5">
                <Avatar a={{ name: p.name, handle: p.handle, photo: p.photo, headline: p.headline }} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 truncate">{p.handle ? <Link href={`/t/${p.handle}`} className="hover:underline">{p.name}</Link> : p.name}</p>
                  {p.headline && <p className="text-xs text-slate-600 line-clamp-2">{p.headline}</p>}
                  {p.handle && <Link href={`/t/${p.handle}`} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-700 border border-slate-400 rounded-full px-3 py-1 hover:bg-slate-50"><UserPlus className="w-3.5 h-3.5" /> Connect</Link>}
                </div>
              </div>
            ))}
          </SideBox>
        )}
        <p className="text-[11px] text-slate-500 px-2">Edcruiter · <Link href="/courses" className="hover:underline">Courses</Link> · <Link href="/fairs/terms" className="hover:underline">Terms</Link></p>
      </aside>
    </div>
  );
}

function SideBox({ title, more, children }: { title: string; more: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <h2 className="px-4 pt-3 pb-1 font-bold text-slate-900">{title}</h2>
      {children}
      <Link href={more.href} className="block border-t border-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">{more.label} →</Link>
    </section>
  );
}

function PromotedJob({ job }: { job: TeacherJob }) {
  return (
    <article className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <header className="flex gap-3">
        <SchoolLogo school={job.school} size="w-10 h-10 text-sm" />
        <div className="min-w-0">
          <Link href={`/schools/${job.school.id}`} className="text-sm font-semibold text-slate-900 hover:text-indigo-700">{job.school.name}</Link>
          <p className="text-xs text-slate-500 flex items-center gap-1"><Sparkles className="w-3 h-3" /> Promoted</p>
        </div>
      </header>
      <p className="text-slate-800">We are hiring: <strong>{job.title}</strong>{job.openings > 1 ? ` (${job.openings} openings)` : ''}.</p>
      <Link href={`/jobs/${job.id}`} onClick={() => openedJob(job)} className="block rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 p-4">
        <p className="font-bold text-slate-900">{job.title}</p>
        <p className="text-sm text-slate-600 flex flex-wrap gap-x-3">
          {job.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{job.location}</span>}
          {job.salary && <span>{job.salary}</span>}
          {job.subject && <span>{job.subject}</span>}
        </p>
        <span className={`${buttonClass('primary', 'sm')} mt-3`}><Briefcase className="w-4 h-4" /> See job and apply</span>
      </Link>
    </article>
  );
}

function Composer({ group, groupName, onPost }: { group: string; groupName: string; onPost: (text: string, link: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        if (await onPost(text, link)) { setText(''); setLink(''); setShowLink(false); }
        setBusy(false);
      }}
    >
      <label className="sr-only" htmlFor="post-text">Write a post</label>
      <textarea id="post-text" className={`${inputClass} min-h-20`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder={group ? `Post in ${groupName}` : 'Ask a question or share something that worked in your class'} />
      {showLink && <input className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" aria-label="Link" />}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setShowLink(!showLink)}><Link2 className="w-4 h-4" /> {showLink ? 'No link' : 'Add a link'}</button>
        <button type="submit" className={buttonClass('primary', 'sm')} disabled={busy || text.trim().length < 2}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Post</button>
      </div>
    </form>
  );
}

function Avatar({ a, size = 'w-10 h-10' }: { a: Author; size?: string }) {
  return (
    <div className={`${size} rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold overflow-hidden shrink-0`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.photo ? <img src={a.photo} alt="" className="w-full h-full object-cover" /> : a.name.charAt(0).toUpperCase()}
    </div>
  );
}

function Name({ a }: { a: Author }) {
  if (a.school_id) return <Link href={`/schools/${a.school_id}`} className="font-semibold text-slate-900 hover:text-indigo-700">{a.name}</Link>;
  return a.handle ? <Link href={`/t/${a.handle}`} className="font-semibold text-slate-900 hover:text-indigo-700">{a.name}</Link> : <span className="font-semibold text-slate-900">{a.name}</span>;
}

function PostCard({ post, showGroup, act }: { post: Post; showGroup: boolean; act: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [comment, setComment] = useState('');
  const [open, setOpen] = useState(post.comments.length > 0 && post.comments.length <= 3);
  const report = async (target: 'post' | 'comment', id: string) => {
    const reason = window.prompt('What is wrong with it? Edcruiter will look at it.');
    if (reason) await act({ action: 'report', target, id, reason });
  };
  return (
    <article className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
      <header className="flex gap-3">
        <Avatar a={post.author} />
        <div className="min-w-0 flex-1">
          <p className="text-sm"><Name a={post.author} />{showGroup && post.group && <span className="text-slate-500"> in {post.group.name}</span>}</p>
          <p className="text-xs text-slate-500">{[post.author.headline, timeAgo(post.created_at)].filter(Boolean).join(' · ')}</p>
        </div>
      </header>
      <p className="text-slate-800 whitespace-pre-line break-words">{post.text}</p>
      {post.link && <a href={post.link} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-sm text-indigo-700 font-semibold break-all">{post.link}</a>}
      <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
        <button type="button" aria-pressed={post.i_found_helpful} onClick={() => act({ action: 'helpful', post_id: post.id, on: !post.i_found_helpful })} className={`${buttonClass('ghost', 'sm')} ${post.i_found_helpful ? 'text-indigo-700' : ''}`}>
          <ThumbsUp className="w-4 h-4" /> Helpful{post.helpful > 0 ? ` (${post.helpful})` : ''}
        </button>
        <button type="button" onClick={() => setOpen(!open)} className={buttonClass('ghost', 'sm')}><MessageCircle className="w-4 h-4" /> {post.comments.length > 0 ? `${post.comments.length} comment${post.comments.length === 1 ? '' : 's'}` : 'Comment'}</button>
        <span className="flex-1" />
        {post.mine
          ? <button type="button" onClick={() => window.confirm('Delete this post?') && act({ action: 'delete', kind: 'post', id: post.id })} className={buttonClass('ghost', 'sm')} aria-label="Delete post"><Trash2 className="w-4 h-4" /></button>
          : <button type="button" onClick={() => report('post', post.id)} className={buttonClass('ghost', 'sm')} aria-label="Report post"><Flag className="w-4 h-4" /></button>}
      </div>
      {open && (
        <div className="space-y-3">
          {post.comments.map((c) => (
            <div key={c.id} className="flex gap-2">
              <Avatar a={c.author} size="w-8 h-8 text-sm" />
              <div className="bg-slate-50 rounded-xl px-3 py-2 flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm">
                  <Name a={c.author} /><span className="text-xs text-slate-500">{timeAgo(c.created_at)}</span>
                  <span className="flex-1" />
                  {c.mine
                    ? <button type="button" className="text-xs text-slate-500 hover:text-rose-700" onClick={() => act({ action: 'delete', kind: 'comment', id: c.id })}>Delete</button>
                    : <button type="button" className="text-xs text-slate-500 hover:text-rose-700" onClick={() => report('comment', c.id)}>Report</button>}
                </div>
                <p className="text-sm text-slate-800 whitespace-pre-line break-words">{c.text}</p>
              </div>
            </div>
          ))}
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act({ action: 'comment', post_id: post.id, text: comment })) setComment(''); }}>
            <input className={inputClass} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment" aria-label="Write a comment" />
            <button type="submit" className={buttonClass('secondary', 'sm')} disabled={!comment.trim()}>Reply</button>
          </form>
        </div>
      )}
    </article>
  );
}
