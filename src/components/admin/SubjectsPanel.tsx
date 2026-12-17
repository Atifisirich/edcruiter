'use client';

/**
 * The school's subjects, in one list that every form and test uses. HR adds a
 * subject here once and it appears in vacancies, candidates, lead lists and the
 * AI test creator. Each subject says plainly whether a test exists for it, and
 * a missing one is a click away from being created.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Plus, TriangleAlert, X } from 'lucide-react';
import { buttonClass, inputClass } from './ui';
import SubjectSuggestions from './SubjectSuggestions';

interface Row { name: string; own: boolean; tests: string[] }

export default function SubjectsPanel({ schoolId, onChanged }: { schoolId: string; onChanged?: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/subjects?school_id=${encodeURIComponent(schoolId)}`;

  const load = useCallback(async () => {
    const res = await fetch(url);
    if (res.ok) setRows((await res.json()).subjects);
  }, [url]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  const send = async (method: 'POST' | 'DELETE', subject: string) => {
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: subject }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      setMessage({ ok: true, text: method === 'POST' ? (data.existed ? `${data.subject} was already in the list.` : `${data.subject} added. It now appears in every form. Create its AI test below.`) : 'Removed.' });
      if (method === 'POST') setName('');
      await load();
      onChanged?.();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' });
    } finally { setBusy(false); }
  };

  const missing = (rows ?? []).filter((r) => r.tests.length === 0);

  return (
    <>
    <section className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
      <div>
        <h2 className="text-sm font-black text-slate-900">Subjects</h2>
        <p className="text-xs text-slate-500">One list for the whole school. A subject added here appears in vacancies, candidates and test creation. A teacher is only given a test for their own subject.</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send('POST', name); }} className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a subject, for example Sanskrit" maxLength={40} className={`${inputClass} flex-1 min-w-[12rem]`} aria-label="New subject" />
        <button type="submit" disabled={busy || !name.trim()} className={buttonClass('primary', 'sm')}><Plus className="h-4 w-4" /> Add subject</button>
      </form>
      {message && <p role="status" className={`text-xs font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}
      {rows && missing.length > 0 && <p className="text-xs text-amber-800">{missing.length} subject{missing.length === 1 ? ' has' : 's have'} no active test yet. Teachers in those subjects cannot be sent a link.</p>}
      <ul className="flex flex-wrap gap-2">
        {(rows ?? []).map((r) => (
          <li key={r.name} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${r.tests.length ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
            {r.tests.length ? <CheckCircle2 className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
            {r.name}
            {r.tests.length === 0 && <Link href={`/admin/tests?subject=${encodeURIComponent(r.name)}`} className="underline">needs an AI test</Link>}
            {r.own && <button type="button" onClick={() => void send('DELETE', r.name)} disabled={busy} aria-label={`Remove ${r.name}`} className="ml-0.5 rounded-full hover:bg-black/10"><X className="h-3 w-3" /></button>}
          </li>
        ))}
      </ul>
    </section>
    <SubjectSuggestions schoolId={schoolId} onChanged={onChanged} />
    </>
  );
}
