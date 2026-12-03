'use client';

/** One conversation and the reply box. Used by teachers and by schools. */

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { buttonClass } from '@/components/admin/ui';
import { netApi, timeAgo } from './api';

interface Msg { id: string; mine: boolean; from_name: string; text: string; created_at: string }

export default function Conversation({ api, thread, title, onSent, newTo }: {
  /** The messages route, with any query string it needs (school_id). */
  api: string;
  thread: string | null;
  title: React.ReactNode;
  onSent: (thread: string | null) => void;
  /** When there is no conversation yet: who to write to, as the POST body. */
  newTo?: Record<string, string>;
}) {
  const [messages, setMessages] = useState<Msg[] | null>(thread ? null : []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const sep = api.includes('?') ? '&' : '?';

  useEffect(() => {
    if (!thread) return;
    let alive = true;
    const load = () => netApi<{ messages: Msg[] }>(`${api}${sep}thread=${encodeURIComponent(thread)}`)
      .then((d) => { if (alive) setMessages(d.messages); })
      .catch((e) => { if (alive) setError(e.message); });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    return () => { alive = false; clearInterval(timer); };
  }, [api, sep, thread]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const r = await netApi<{ thread?: string }>(api, 'POST', { ...(thread ? { thread } : newTo), text });
      setText('');
      const id = thread ?? r.thread ?? null;
      if (id) {
        const d = await netApi<{ messages: Msg[] }>(`${api}${sep}thread=${encodeURIComponent(id)}`);
        setMessages(d.messages);
      }
      onSent(id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-[70vh] min-h-96 bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 font-semibold text-slate-900">{title}</div>
      <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-slate-50" aria-live="polite">
        {messages === null && <p className="text-sm text-slate-500">Loading…</p>}
        {messages?.length === 0 && <p className="text-sm text-slate-500 text-center py-8">No messages yet. Say hello.</p>}
        {messages?.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${m.mine ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-800'}`}>
              {!m.mine && m.from_name && <p className="text-[11px] font-semibold text-slate-500">{m.from_name}</p>}
              <p className="text-sm whitespace-pre-line break-words">{m.text}</p>
              <p className={`text-[10px] mt-0.5 ${m.mine ? 'text-indigo-200' : 'text-slate-400'}`}>{timeAgo(m.created_at)}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="px-4 py-2 text-sm text-rose-700 bg-rose-50 border-t border-rose-100">{error}</p>}
      <form onSubmit={send} className="flex gap-2 p-3 border-t border-slate-200">
        <label htmlFor="msg" className="sr-only">Write a message</label>
        <textarea
          id="msg" rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(e); } }}
          placeholder="Write a message" className="flex-1 resize-none px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:border-indigo-500 focus:outline-none"
        />
        <button type="submit" className={buttonClass('primary')} disabled={busy || !text.trim()} aria-label="Send">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </form>
    </div>
  );
}
