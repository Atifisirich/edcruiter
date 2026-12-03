'use client';

/** The list of conversations and the open one, side by side (one at a time on a phone). */

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { netApi, timeAgo } from './api';
import Conversation from './Conversation';
import { Avatar } from './PersonRow';

export interface ThreadCard {
  id: string;
  with: { name: string; handle: string | null; photo: string; school_id: string | null; party: string };
  last_text: string; last_at: string; mine_last: boolean; unread: number;
}

export default function Inbox({ api, start, empty, onUnauthorized }: {
  api: string;
  /** Open or start a conversation with this person on load. */
  start?: { match: (t: ThreadCard) => boolean; title: string; body: Record<string, string> } | null;
  empty: React.ReactNode;
  onUnauthorized?: () => void;
}) {
  const [threads, setThreads] = useState<ThreadCard[] | null>(null);
  const [open, setOpen] = useState<{ id: string | null; title: string; body?: Record<string, string> } | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(() => netApi<{ threads: ThreadCard[] }>(api).then((d) => setThreads(d.threads)), [api]);

  useEffect(() => {
    let alive = true;
    netApi<{ threads: ThreadCard[] }>(api)
      .then((d) => {
        if (!alive) return;
        setThreads(d.threads);
        if (start) {
          const found = d.threads.find(start.match);
          setOpen(found ? { id: found.id, title: found.with.name } : { id: null, title: start.title, body: start.body });
        }
      })
      .catch((e) => { if (!alive) return; if (e.status === 401 && onUnauthorized) onUnauthorized(); else setError(e.message); });
    return () => { alive = false; };
  }, [api, start, onUnauthorized]);

  if (error) return <p role="alert" className="text-rose-700">{error}</p>;
  if (!threads) return <p className="text-slate-500">Loading…</p>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-[300px_1fr] gap-4">
      <ul className={`bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden md:block ${open ? 'hidden' : ''}`}>
        {threads.length === 0 && <li className="p-6 text-center text-sm text-slate-600">{empty}</li>}
        {threads.map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => { setOpen({ id: t.id, title: t.with.name }); setThreads(threads.map((x) => (x.id === t.id ? { ...x, unread: 0 } : x))); }} className={`w-full flex gap-3 p-3 text-left hover:bg-slate-50 ${open?.id === t.id ? 'bg-indigo-50' : ''}`}>
              <Avatar name={t.with.name} photo={t.with.photo} size="w-10 h-10" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className={`truncate ${t.unread ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>{t.with.name}</p>
                  <span className="text-[11px] text-slate-400 shrink-0">{timeAgo(t.last_at)}</span>
                </div>
                <p className={`text-sm truncate ${t.unread ? 'text-slate-900' : 'text-slate-500'}`}>{t.mine_last ? 'You: ' : ''}{t.last_text}</p>
              </div>
              {t.unread > 0 && <span className="self-center min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">{t.unread}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className={open ? '' : 'hidden md:block'}>
        {open ? (
          <div className="space-y-2">
            <button type="button" onClick={() => setOpen(null)} className="md:hidden inline-flex items-center gap-1 text-sm text-indigo-700 font-semibold"><ArrowLeft className="w-4 h-4" /> All messages</button>
            <Conversation
              key={open.id ?? 'new'}
              api={api}
              thread={open.id}
              title={open.title}
              newTo={open.body}
              onSent={(id) => { void reload(); if (id && !open.id) setOpen({ id, title: open.title }); }}
            />
          </div>
        ) : (
          <div className="h-full min-h-60 bg-white border border-dashed border-slate-300 rounded-2xl flex items-center justify-center text-sm text-slate-500">Choose a conversation</div>
        )}
      </div>
    </div>
  );
}
