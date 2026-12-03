'use client';

/** For school staff: post an update to the teacher community, and see recent posts. */

import React, { useEffect, useState } from 'react';
import { Megaphone, Trash2 } from 'lucide-react';
import { buttonClass, Card, CardHeader, inputClass } from '@/components/admin/ui';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import { netApi, timeAgo } from './api';

interface P { id: string; text: string; link: string; created_at: string }

export default function SchoolPosts({ schoolId }: { schoolId: string }) {
  const url = `/api/network/school-posts?school_id=${schoolId}`;
  const [posts, setPosts] = useState<P[] | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    let alive = true;
    netApi<{ posts: P[] }>(url).then((d) => { if (alive) setPosts(d.posts); }).catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [url]);

  const post = async () => {
    setBusy(true);
    setError('');
    setOk('');
    try {
      setPosts((await netApi<{ posts: P[] }>(url, 'POST', { text, link })).posts);
      setText('');
      setLink('');
      setOk('Posted. Teachers see it in the community feed and on your school page.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this post?')) return;
    try {
      const res = await fetch(`${url}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      setPosts(d.posts);
    } catch (e) {
      setError((e as Error).message || 'Could not delete.');
    }
  };

  return (
    <Card>
      <CardHeader title="Post to teachers" description="Share school news, a new job, or a walk-in date. It shows in the teacher community feed and on your school page. Up to 5 a day." />
      <div className="space-y-3">
        {error && <ErrorNote>{error}</ErrorNote>}
        {ok && <OkNote>{ok}</OkNote>}
        <textarea aria-label="Your post" className={`${inputClass} min-h-24`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="We are hiring two Maths teachers for Classes 9 and 10. Walk-in interviews on Saturday." />
        <input aria-label="Link (optional)" className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link (optional), https://" />
        <button type="button" className={buttonClass('primary')} disabled={busy || text.trim().length < 2} onClick={post}><Megaphone className="w-4 h-4" /> Post</button>
        {posts && posts.length > 0 && (
          <ul className="divide-y divide-slate-100 pt-2">
            {posts.map((p) => (
              <li key={p.id} className="py-2.5 flex gap-3 items-start">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-800 whitespace-pre-line break-words line-clamp-3">{p.text}</p>
                  <p className="text-xs text-slate-400">{timeAgo(p.created_at)}</p>
                </div>
                <button type="button" aria-label="Delete post" className={buttonClass('ghost', 'sm')} onClick={() => remove(p.id)}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
