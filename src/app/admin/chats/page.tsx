'use client';

/**
 * WhatsApp chats: every conversation on the school's WhatsApp number. A
 * recruiter reads replies, answers freely while the 24-hour window is open,
 * and otherwise sends an approved template with its blanks filled in.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle, ArrowLeft, Check, CheckCheck, Clock, FileText, Image as ImageIcon, Loader2, MessageSquarePlus,
  Mic, Search, Send, Settings2, Video,
} from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, EmptyState, PageHeader, buttonClass, inputClass } from '@/components/admin/ui';
import TemplateComposer, { type FillValues } from '@/components/admin/whatsapp/TemplateComposer';
import TemplatesPanel from '@/components/admin/whatsapp/TemplatesPanel';
import type { WaTemplate } from '@/lib/whatsappTemplates';
import type { ChatSummary } from '@/lib/whatsappInbox';

interface ThreadMessage {
  id: string;
  direction: 'in' | 'out';
  text: string;
  template: string | null;
  at: string;
  status: string;
  sender: string | null;
  media: { kind: string; filename?: string; mime?: string; caption?: string } | null;
  error: string | null;
}
interface Thread {
  contact: string;
  display: string;
  name: string;
  candidate: { id: string; name: string; subject?: string; segment?: string; status?: string } | null;
  window_expires_at: string | null;
  opted_out: boolean;
  consent: boolean;
  values: FillValues | null;
  templates_error: string | null;
  messages: ThreadMessage[];
}
interface ChatsData {
  number: { display: string; name: string; provider: string; status: string } | null;
  chats: ChatSummary[];
  unread: number;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString() ? time(iso) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

function left(expires: string | null, now: number): string | null {
  if (!expires) return null;
  const ms = new Date(expires).getTime() - now;
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function Ticks({ status }: { status: string }) {
  if (status === 'read') return <CheckCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Read" />;
  if (status === 'delivered') return <CheckCheck className="h-3.5 w-3.5 text-slate-400" aria-label="Delivered" />;
  if (status === 'sent') return <Check className="h-3.5 w-3.5 text-slate-400" aria-label="Sent" />;
  if (status === 'queued') return <Clock className="h-3.5 w-3.5 text-slate-400" aria-label="Sending" />;
  return null;
}

const MEDIA_ICON: Record<string, React.ElementType> = { image: ImageIcon, document: FileText, audio: Mic, video: Video, sticker: ImageIcon };

function ChatsInner() {
  const { schoolId, toast, user, candidates } = useAdmin();
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<'chats' | 'templates'>(params.get('tab') === 'templates' ? 'templates' : 'chats');
  const [data, setData] = useState<ChatsData | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'open'>('all');
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [templates, setTemplates] = useState<WaTemplate[]>([]);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [newChat, setNewChat] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const bottom = useRef<HTMLDivElement>(null);
  const readOnly = user?.role === 'FINAL_DECISION_MAKER' || user?.role === 'INSTITUTE_HEAD';

  const contactParam = params.get('contact');
  const candidateParam = params.get('candidate');
  const selected = contactParam || (candidateParam ? `candidate:${candidateParam}` : null);

  const loadChats = useCallback(async () => {
    try {
      const r = await fetch(`/api/whatsapp/chats?school_id=${encodeURIComponent(schoolId)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load the chats.');
      setData(d);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the chats.');
    }
  }, [schoolId]);

  const loadTemplates = useCallback(async (fresh = false) => {
    const r = await fetch(`/api/whatsapp/templates?school_id=${encodeURIComponent(schoolId)}${fresh ? '&fresh=1' : ''}`);
    const d = await r.json().catch(() => ({}));
    setTemplates(d.templates ?? []);
    setTemplatesError(d.error ?? null);
    setCanCreate(!!d.can_create);
  }, [schoolId]);

  const loadThread = useCallback(async (quiet = false) => {
    if (!selected) { setThread(null); return; }
    if (!quiet) setThreadLoading(true);
    const q = selected.startsWith('candidate:') ? `candidate_id=${encodeURIComponent(selected.slice(10))}` : `contact=${encodeURIComponent(selected)}`;
    try {
      const r = await fetch(`/api/whatsapp/chats/thread?school_id=${encodeURIComponent(schoolId)}&${q}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not open this chat.');
      setThread(d);
    } catch (e) {
      if (!quiet) { setThread(null); toast(e instanceof Error ? e.message : 'Could not open this chat.', 'error'); }
    } finally {
      if (!quiet) setThreadLoading(false);
    }
  }, [schoolId, selected, toast]);

  useEffect(() => {
    const t = window.setTimeout(() => { void loadChats(); void loadTemplates(); }, 0);
    return () => window.clearTimeout(t);
  }, [loadChats, loadTemplates]);
  useEffect(() => {
    const t = window.setTimeout(() => void loadThread(), 0);
    return () => window.clearTimeout(t);
  }, [loadThread]);

  // New replies show up without a reload.
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); void loadChats(); if (selected) void loadThread(true); }, 15_000);
    return () => clearInterval(t);
  }, [loadChats, loadThread, selected]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [thread?.messages.length, thread?.contact]);

  const go = (query: string) => { setText(''); setShowTemplates(false); router.push(`/admin/chats${query}`); };
  const open = (contact: string) => go(`?contact=${encodeURIComponent(contact)}`);

  const chats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.chats ?? []).filter((c) => {
      if (filter === 'unread' && !c.unread) return false;
      if (filter === 'open' && !c.window_expires_at) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.contact.includes(q.replace(/\D/g, '') || '~') || (c.candidate?.subject || '').toLowerCase().includes(q);
    });
  }, [data, search, filter]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!newChat || q.length < 2) return [];
    return candidates.filter((c) => c.phone && (c.name.toLowerCase().includes(q) || c.phone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '~'))).slice(0, 8);
  }, [candidates, search, newChat]);

  const windowLeft = left(thread?.window_expires_at ?? null, now);

  const post = async (payload: Record<string, unknown>): Promise<{ ok: boolean; consentNeeded?: boolean }> => {
    if (!thread) return { ok: false };
    const target = thread.candidate ? { candidate_id: thread.candidate.id } : { contact: thread.contact };
    const r = await fetch('/api/whatsapp/chats/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: schoolId, ...target, ...payload }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      toast(d.error || 'The message was not sent.', 'error');
      return { ok: false, consentNeeded: !!d.consent_needed };
    }
    await Promise.all([loadThread(true), loadChats()]);
    return { ok: true };
  };

  const sendText = async () => {
    if (!text.trim()) return;
    setSending(true);
    const r = await post({ text });
    setSending(false);
    if (r.ok) setText('');
  };

  if (error && !data) {
    return <div className="p-6"><EmptyState Icon={AlertTriangle} title="Could not load WhatsApp chats" description={error} /></div>;
  }

  const notConnected = data && !data.number;

  return (
    <div className="space-y-4">
      <PageHeader
        title="WhatsApp chats"
        description={data?.number ? `Messages on ${data.number.display || 'the school number'} (${data.number.name}). Teachers see the school's name, not yours.` : 'Messages to and from teachers on the school WhatsApp number.'}
        badge={data?.unread ? <Badge tone="emerald">{data.unread} unread</Badge> : undefined}
        actions={
          <div className="flex gap-2">
            <button type="button" onClick={() => setTab('chats')} className={buttonClass(tab === 'chats' ? 'primary' : 'secondary', 'sm')}>Chats</button>
            <button type="button" onClick={() => setTab('templates')} className={buttonClass(tab === 'templates' ? 'primary' : 'secondary', 'sm')}>Templates</button>
          </div>
        }
      />

      {notConnected && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <AlertTriangle className="h-4 w-4" /> This school has not connected a WhatsApp number yet.
          <Link href="/admin/whatsapp" className={buttonClass('secondary', 'sm')}><Settings2 className="h-4 w-4" /> Connect it</Link>
        </div>
      )}

      {tab === 'templates' ? (
        <TemplatesPanel schoolId={schoolId} templates={templates} canCreate={canCreate} error={templatesError} onReload={() => loadTemplates(true)} />
      ) : (
        <div className="grid h-[calc(100vh-14rem)] min-h-[480px] overflow-hidden rounded-3xl border border-slate-200 bg-white md:grid-cols-[320px_1fr]">
          {/* The list of chats */}
          <aside className={`flex min-h-0 flex-col border-r border-slate-200 ${selected ? 'hidden md:flex' : 'flex'}`}>
            <div className="space-y-2 border-b border-slate-100 p-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={newChat ? 'Find a teacher by name or phone…' : 'Search chats'} className={`${inputClass} w-full pl-9`} aria-label="Search" />
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(['all', 'unread', 'open'] as const).map((f) => (
                  <button key={f} type="button" onClick={() => { setFilter(f); setNewChat(false); }} className={`rounded-full px-2.5 py-1 font-semibold ${filter === f && !newChat ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                    {f === 'all' ? 'All' : f === 'unread' ? 'Unread' : 'Can reply freely'}
                  </button>
                ))}
                {!readOnly && (
                  <button type="button" onClick={() => setNewChat((n) => !n)} className={`ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${newChat ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}`}>
                    <MessageSquarePlus className="h-3.5 w-3.5" /> New chat
                  </button>
                )}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {newChat ? (
                <ul>
                  {search.trim().length < 2 && <li className="p-4 text-sm text-slate-500">Type a teacher&apos;s name or phone number.</li>}
                  {search.trim().length >= 2 && !matches.length && <li className="p-4 text-sm text-slate-500">No teacher with a phone number matches.</li>}
                  {matches.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => { setNewChat(false); setSearch(''); go(`?candidate=${encodeURIComponent(c.id)}`); }} className="w-full px-4 py-3 text-left hover:bg-slate-50">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.phone} · {c.applied_subject}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !data ? (
                <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
              ) : !chats.length ? (
                <p className="p-4 text-sm text-slate-500">{data.chats.length ? 'No chat matches.' : 'No WhatsApp messages yet. Start one with New chat.'}</p>
              ) : (
                <ul>
                  {chats.map((c) => {
                    const active = c.contact === thread?.contact;
                    const open_ = left(c.window_expires_at, now);
                    return (
                      <li key={c.contact}>
                        <button type="button" onClick={() => open(c.contact)} className={`w-full border-b border-slate-50 px-4 py-3 text-left ${active ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
                          <div className="flex items-baseline justify-between gap-2">
                            <p className={`truncate text-sm ${c.unread ? 'font-black text-slate-900' : 'font-semibold text-slate-800'}`}>{c.name}</p>
                            <span className={`shrink-0 text-[11px] ${c.unread ? 'font-bold text-emerald-700' : 'text-slate-400'}`}>{when(c.last.at)}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            {c.last.direction === 'out' && <Ticks status={c.last.status} />}
                            <p className="truncate text-xs text-slate-500">{c.last.text}</p>
                            {c.unread > 0 && <span className="ml-auto shrink-0 rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {c.candidate?.subject && <span className="text-[11px] text-slate-400">{c.candidate.subject}</span>}
                            {open_ && <span className="rounded bg-emerald-50 px-1 text-[11px] font-semibold text-emerald-700">{open_} to reply</span>}
                            {c.opted_out && <span className="rounded bg-rose-50 px-1 text-[11px] font-semibold text-rose-700">Opted out</span>}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* One chat */}
          <section className={`min-h-0 flex-col ${selected ? 'flex' : 'hidden md:flex'}`}>
            {!selected ? (
              <div className="m-auto max-w-sm p-6 text-center text-sm text-slate-500">Choose a chat, or start one with <b>New chat</b>.</div>
            ) : threadLoading && !thread ? (
              <div className="m-auto"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
            ) : !thread ? (
              <div className="m-auto p-6 text-sm text-slate-500">This chat could not be opened.</div>
            ) : (
              <>
                <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3">
                  <button type="button" onClick={() => router.push('/admin/chats')} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back to chats"><ArrowLeft className="h-5 w-5" /></button>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-900">{thread.name}</p>
                    <p className="text-xs text-slate-500">{thread.display}{thread.candidate?.subject ? ` · ${thread.candidate.subject}` : ''}{thread.candidate?.segment ? ` · ${thread.candidate.segment}` : ''}</p>
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {windowLeft
                      ? <Badge tone="emerald"><Clock className="mr-1 inline h-3 w-3" />{windowLeft} left to reply freely</Badge>
                      : <Badge tone="slate">Templates only</Badge>}
                    {thread.candidate && <Link href={`/admin/candidates/${thread.candidate.id}`} className={buttonClass('secondary', 'sm')}>Profile</Link>}
                  </div>
                </header>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-[#efeae2] px-3 py-4 sm:px-6">
                  {!thread.messages.length && <p className="mx-auto w-fit rounded-lg bg-white/80 px-3 py-1.5 text-xs text-slate-600">No messages yet. Start with a template below.</p>}
                  {thread.messages.map((m, i) => {
                    const prev = thread.messages[i - 1];
                    const newDay = !prev || day(prev.at) !== day(m.at);
                    const Icon = m.media ? MEDIA_ICON[m.media.kind] ?? FileText : null;
                    return (
                      <React.Fragment key={m.id}>
                        {newDay && <p className="mx-auto my-2 w-fit rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{day(m.at)}</p>}
                        <div className={`flex ${m.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm sm:max-w-[70%] ${m.direction === 'out' ? 'rounded-tr-sm bg-[#d9fdd3]' : 'rounded-tl-sm bg-white'} ${m.error ? 'ring-1 ring-rose-300' : ''}`}>
                            {m.template && <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">Template · {m.template.replace(/_/g, ' ')}</p>}
                            {m.media && Icon && (
                              <a href={`/api/whatsapp/media?school_id=${encodeURIComponent(schoolId)}&id=${encodeURIComponent(m.id)}`} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-slate-100">
                                <Icon className="h-4 w-4" /> Open {m.media.filename || m.media.kind}
                              </a>
                            )}
                            {(!m.media || m.media.caption) && <p className="whitespace-pre-wrap break-words text-slate-900">{m.text}</p>}
                            <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                              {m.sender && <span>{m.sender} ·</span>}
                              <span>{time(m.at)}</span>
                              {m.direction === 'out' && <Ticks status={m.status} />}
                            </div>
                            {m.error && <p className="mt-1 text-[11px] font-semibold text-rose-700">{m.error}</p>}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  <div ref={bottom} />
                </div>

                {readOnly ? (
                  <p className="border-t border-slate-200 p-3 text-center text-xs text-slate-500">Management can read chats. Replies are sent by HR and the school admin.</p>
                ) : thread.opted_out ? (
                  <p className="border-t border-slate-200 bg-rose-50 p-3 text-center text-sm text-rose-900">This teacher replied STOP. WhatsApp messages to them are blocked.</p>
                ) : (
                  <div className={`space-y-2 border-t border-slate-200 bg-slate-50 p-3 ${showTemplates || !windowLeft ? "max-h-[65%] shrink-0 overflow-y-auto" : ""}`}>
                    {(showTemplates || !windowLeft) && (
                      <>
                        {!windowLeft && (
                          <p className="text-xs text-slate-600">
                            {thread.messages.some((m) => m.direction === 'in')
                              ? 'More than 24 hours have passed since this teacher last wrote, so WhatsApp only allows an approved template. When they reply, you can type freely again.'
                              : 'This teacher has not written to the school yet, so WhatsApp only allows an approved template. When they reply, you can type freely for 24 hours.'}
                          </p>
                        )}
                        <TemplateComposer
                          key={thread.contact}
                          templates={templates}
                          values={thread.values}
                          needsConsent={!thread.consent}
                          loadError={templatesError || thread.templates_error}
                          onClose={windowLeft ? () => setShowTemplates(false) : undefined}
                          onSend={async (template, consentConfirmed) => {
                            const r = await post({ template, consent_confirmed: consentConfirmed });
                            if (r.ok) { setShowTemplates(false); toast('Template sent.', 'success'); }
                            return r.ok;
                          }}
                        />
                      </>
                    )}
                    {windowLeft && !showTemplates && (
                      <div className="flex items-end gap-2">
                        <textarea
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendText(); } }}
                          rows={Math.min(5, Math.max(1, text.split('\n').length))}
                          placeholder="Type a message"
                          className={`${inputClass} flex-1 resize-none`}
                          aria-label="Message"
                        />
                        <button type="button" onClick={() => setShowTemplates(true)} className={buttonClass('secondary')} title="Send a template">Template</button>
                        <button type="button" onClick={() => void sendText()} disabled={sending || !text.trim()} className={buttonClass('primary')} aria-label="Send">
                          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default function ChatsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}>
      <ChatsInner />
    </Suspense>
  );
}
