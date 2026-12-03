'use client';

/** The teacher community: a feed of posts, and groups by subject, level, board and city. Signed-in teachers only. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Flag, Link2, Loader2, MessageCircle, Send, ThumbsUp, Trash2, Users } from 'lucide-react';
import { buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import { netApi, NetApiError, timeAgo } from '@/components/network/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';
import TeacherNav from '@/components/network/TeacherNav';

interface Author { name: string; handle: string | null; photo: string; headline: string; school_id?: string }
interface Group { id: string; name: string; type: string }
interface Post {
  id: string; group: Group | null; author: Author; mine: boolean; text: string; link: string; created_at: string;
  helpful: number; i_found_helpful: boolean; comments: { id: string; author: Author; mine: boolean; text: string; created_at: string }[];
}
interface Feed { posts: Post[]; more: boolean; groups: Group[]; my_groups: string[]; suggested: string[]; me: { name: string; handle: string | null; verified: boolean } }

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
    <>
    <TeacherNav />
    <div className="max-w-6xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
      <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
          <p className="font-bold text-slate-900">{data.me.name}</p>
          {data.me.handle
            ? <Link href={`/t/${data.me.handle}`} className="text-sm text-indigo-700 font-semibold">My profile page</Link>
            : <Link href="/teacher/account" className="text-sm text-indigo-700 font-semibold">Make your profile page visible</Link>}
        </div>
        <nav aria-label="Groups" className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-black text-slate-900">{current ? current.name : 'Teacher community'}</h1>
          {current && (
            <button type="button" className={buttonClass(member ? 'secondary' : 'primary', 'sm')} onClick={() => act({ action: member ? 'leave' : 'join', group })}>
              <Users className="w-4 h-4" /> {member ? 'Leave group' : 'Join group'}
            </button>
          )}
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data.me.verified && <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-2.5">Confirm your email to post and comment. <Link href="/teacher/account" className="font-semibold underline">Send the link again</Link></p>}
        <Composer group={group} groupName={current?.name ?? ''} onPost={(text, link) => act({ action: 'post', text, link, group })} />
        {data.posts.length === 0 && <p className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-600">No posts yet. Ask a question or share something that worked in your class.</p>}
        {data.posts.map((p) => <PostCard key={p.id} post={p} showGroup={!group} act={act} />)}
        {data.more && (
          <button type="button" className={`${buttonClass('secondary')} w-full`} onClick={more} disabled={loadingMore}>
            {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />} Older posts
          </button>
        )}
      </main>
    </div>
    </>
  );
}

function Composer({ group, groupName, onPost }: { group: string; groupName: string; onPost: (text: string, link: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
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
    <article className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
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
