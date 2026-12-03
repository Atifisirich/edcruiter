'use client';

/** Teachers finding and connecting with each other: connections, requests, and search. */

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, MessageSquare, Search, UserPlus } from 'lucide-react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { netApi, NetApiError } from '@/components/network/api';
import PersonRow, { type Person } from '@/components/network/PersonRow';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';

interface Mine { connections: Person[]; received: Person[]; sent: Person[]; suggestions: Person[] }
type Tab = 'connections' | 'requests' | 'find';

export default function PeoplePage() {
  return <Suspense fallback={null}><People /></Suspense>;
}

function People() {
  const params = useSearchParams();
  const initial = params.get('tab');
  const asked = params.get('q') ?? '';
  const [tab, setTab] = useState<Tab>(asked ? 'find' : initial === 'requests' || initial === 'find' ? initial : 'connections');
  const [mine, setMine] = useState<Mine | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [q, setQ] = useState({ q: '', subject: '', city: '' });
  const [found, setFound] = useState<Person[] | null>(null);
  const [searching, setSearching] = useState(false);

  const reload = useCallback(() => netApi<Mine>('/api/network/connections').then(setMine), []);

  useEffect(() => {
    let alive = true;
    netApi<Mine>('/api/network/connections')
      .then((d) => { if (alive) setMine(d); })
      .catch((e) => { if (!alive) return; if (e instanceof NetApiError && e.status === 401) setSignedOut(true); else setError(e.message); });
    return () => { alive = false; };
  }, []);

  const act = async (body: Record<string, unknown>, done: string) => {
    setError('');
    setOk('');
    try {
      const r = await netApi<{ state: Person['state'] }>('/api/network/connections', 'POST', body);
      setOk(done);
      await reload();
      if (found) setFound(found.map((p) => (p.handle === body.handle || p.teacher_id === body.teacher_id ? { ...p, state: r.state } : p)));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSearching(true);
    setError('');
    try {
      setFound((await netApi<{ people: Person[] }>(`/api/network/connections?${new URLSearchParams(q)}`)).people);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  };

  // A search from the top bar: show it in Find teachers and run it.
  const [lastAsked, setLastAsked] = useState('');
  if (asked && asked !== lastAsked) {
    setLastAsked(asked);
    setTab('find');
    setQ({ q: asked, subject: '', city: '' });
  }
  useEffect(() => {
    if (!asked) return;
    let alive = true;
    netApi<{ people: Person[] }>(`/api/network/connections?${new URLSearchParams({ q: asked, subject: '', city: '' })}`)
      .then((d) => { if (alive) setFound(d.people); })
      .catch((e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [asked]);

  if (signedOut) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-black text-slate-900">Connect with teachers</h1>
        <p className="text-slate-600">Find teachers you have worked with, and teachers in your subject and city.</p>
        <Link href="/teacher/account?join=1" className={buttonClass('primary')}>Join free</Link>
        <p className="text-sm"><Link href="/teacher/account" className="text-indigo-700 font-semibold">I already have an account</Link></p>
      </div>
    );
  }

  const buttons = (p: Person) => {
    if (p.state === 'connected') return <Link href={`/messages?to=${p.handle ?? ''}`} className={buttonClass('secondary', 'sm')}><MessageSquare className="w-4 h-4" /> Message</Link>;
    if (p.state === 'received') return (
      <>
        <button type="button" className={buttonClass('primary', 'sm')} onClick={() => act({ action: 'accept', teacher_id: p.teacher_id }, `You are now connected with ${p.name}.`)}>Accept</button>
        <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => act({ action: 'remove', teacher_id: p.teacher_id }, 'Request ignored.')}>Ignore</button>
      </>
    );
    if (p.state === 'sent') return <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => act({ action: 'remove', teacher_id: p.teacher_id }, 'Request taken back.')}>Requested · Undo</button>;
    return p.handle ? <button type="button" className={buttonClass('primary', 'sm')} onClick={() => act({ action: 'connect', handle: p.handle }, `Request sent to ${p.name}.`)}><UserPlus className="w-4 h-4" /> Connect</button> : null;
  };

  const TABS: { id: Tab; label: string }[] = [
    { id: 'connections', label: `My connections${mine ? ` (${mine.connections.length})` : ''}` },
    { id: 'requests', label: `Requests${mine && mine.received.length ? ` (${mine.received.length})` : ''}` },
    { id: 'find', label: 'Find teachers' },
  ];

  return (
    <>
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">
        <h1 className="text-2xl font-black text-slate-900">People</h1>
        <div role="tablist" className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit max-w-full overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} type="button" onClick={() => setTab(t.id)} className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${tab === t.id ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}`}>{t.label}</button>
          ))}
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {ok && <OkNote>{ok}</OkNote>}
        {!mine ? <p className="text-slate-500">Loading…</p> : (
          <section className="bg-white border border-slate-200 rounded-2xl px-5 py-2">
            {tab === 'connections' && (mine.connections.length === 0
              ? <p className="py-6 text-center text-slate-600">No connections yet. <button type="button" className="text-indigo-700 font-semibold" onClick={() => setTab('find')}>Find teachers you know</button></p>
              : <ul className="divide-y divide-slate-100">{mine.connections.map((p) => <PersonRow key={p.teacher_id} p={p}>{buttons(p)}</PersonRow>)}</ul>)}
            {tab === 'requests' && (
              <>
                {mine.received.length === 0 && <p className="py-6 text-center text-slate-600">No requests waiting.</p>}
                <ul className="divide-y divide-slate-100">{mine.received.map((p) => <PersonRow key={p.teacher_id} p={p}>{buttons(p)}</PersonRow>)}</ul>
                {mine.sent.length > 0 && (
                  <>
                    <h2 className="pt-4 text-sm font-semibold text-slate-500">Requests you sent</h2>
                    <ul className="divide-y divide-slate-100">{mine.sent.map((p) => <PersonRow key={p.teacher_id} p={p}>{buttons(p)}</PersonRow>)}</ul>
                  </>
                )}
              </>
            )}
            {tab === 'find' && (
              <div className="py-3 space-y-4">
                <form onSubmit={search} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input className={`${inputClass} sm:col-span-2`} placeholder="Name, school or skill" aria-label="Name, school or skill" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} />
                  <input className={inputClass} placeholder="Subject" aria-label="Subject" value={q.subject} onChange={(e) => setQ({ ...q, subject: e.target.value })} />
                  <input className={inputClass} placeholder="City" aria-label="City" value={q.city} onChange={(e) => setQ({ ...q, city: e.target.value })} />
                  <button type="submit" className={`${buttonClass('primary')} sm:col-span-4`} disabled={searching}>{searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search</button>
                </form>
                {found ? (
                  found.length === 0 ? <p className="text-center text-slate-600 py-4">No teachers found. Only teachers with a public page show here.</p>
                    : <ul className="divide-y divide-slate-100">{found.map((p) => <PersonRow key={p.teacher_id} p={p}>{buttons(p)}</PersonRow>)}</ul>
                ) : mine.suggestions.length > 0 && (
                  <>
                    <h2 className="text-sm font-semibold text-slate-500">Teachers you may know</h2>
                    <ul className="divide-y divide-slate-100">{mine.suggestions.map((p) => <PersonRow key={p.teacher_id} p={p}>{buttons(p)}</PersonRow>)}</ul>
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
