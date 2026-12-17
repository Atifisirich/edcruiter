'use client';

/**
 * Sending a teacher their test link. Whoever sends it decides which test it is
 * for: the subject and grade level are shown with whether the school has an
 * active test for them. With no test, nothing is sent and the way to create one
 * is one click away. A teacher with no subject yet can be left to choose their
 * own when they open the link.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Copy, Send, X } from 'lucide-react';
import { buttonClass, selectClass } from './ui';
import { copyApplicationMessage } from './copyApplication';
import { isUnresolvedSubject } from '@/lib/subjectCatalog';

export interface LinkTarget {
  id: string;
  name: string;
  phone?: string;
  applied_subject: string;
  applied_segment: string;
}

interface Choices {
  subjects: string[];
  ready: { subject: string; segments: string[] }[];
  segments: string[];
}

type Status = { state: 'ready' } | { state: 'needs_subject' } | { state: 'missing'; message: string };

export default function SendTestLinkModal({ schoolId, candidate, onClose, onSaved }: {
  schoolId: string;
  candidate: LinkTarget;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const unresolved = isUnresolvedSubject(candidate.applied_subject);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [subject, setSubject] = useState(unresolved ? '' : candidate.applied_subject);
  const [segment, setSegment] = useState(candidate.applied_segment);
  const [status, setStatus] = useState<Status | null>(null);
  const [letThemChoose, setLetThemChoose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const query = useCallback((s: string, g: string) => `/api/candidates/subject?school_id=${encodeURIComponent(schoolId)}&subject=${encodeURIComponent(s)}&segment=${encodeURIComponent(g)}`, [schoolId]);

  useEffect(() => {
    void fetch(`/api/candidates/subject?school_id=${encodeURIComponent(schoolId)}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setChoices(d));
  }, [schoolId]);

  useEffect(() => {
    if (!subject) return;
    let live = true;
    void fetch(query(subject, segment)).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live && d?.status) setStatus(d.status); });
    return () => { live = false; };
  }, [subject, segment, query]);

  // What the chosen subject and grade level have: only meaningful once a subject is chosen.
  const current = subject ? status : null;
  const hasTest = (s: string) => choices?.ready.some((r) => r.subject.toLowerCase() === s.toLowerCase()) ?? false;
  const mustChoose = !letThemChoose;
  const canSend = letThemChoose || (!!subject && current?.state === 'ready');

  const prepare = async (): Promise<boolean> => {
    if (letThemChoose || !subject) return true;
    const res = await fetch(`/api/candidates/${encodeURIComponent(candidate.id)}/subject?school_id=${encodeURIComponent(schoolId)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject, segment }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setResult({ ok: false, text: data.error || 'Could not set the subject.' }); return false; }
    onSaved?.();
    return true;
  };

  const copy = async () => {
    setBusy(true); setResult(null);
    try {
      if (!(await prepare())) return;
      await copyApplicationMessage(candidate.id);
      setResult({ ok: true, text: `Message copied. It is for ${letThemChoose ? 'the subject they choose themselves' : `${subject} (${segment})`}. Paste it into WhatsApp or email.` });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Could not copy the message.' });
    } finally { setBusy(false); }
  };

  const whatsapp = async () => {
    setBusy(true); setResult(null);
    try {
      if (!(await prepare())) return;
      const res = await fetch('/api/whatsapp/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, candidate_id: candidate.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || data.reason || 'The WhatsApp message was not sent.');
      setResult({ ok: true, text: `Sent to ${candidate.name} on WhatsApp.` });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'The WhatsApp message was not sent.' });
    } finally { setBusy(false); }
  };

  const createHref = `/admin/tests?subject=${encodeURIComponent(subject)}&segment=${encodeURIComponent(segment)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={`Send the test link to ${candidate.name}`}>
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">Send the test link to {candidate.name}</h2>
            <p className="text-xs text-slate-500">Choose which test this link is for. The teacher is only ever given the test for their own subject.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button>
        </div>

        {unresolved && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            This teacher has no subject yet. Choose it here, or let them choose when they open the link.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">
            Subject
            <select value={subject} onChange={(e) => { setSubject(e.target.value); setLetThemChoose(false); setResult(null); }} className={`${selectClass} mt-1 w-full`} disabled={letThemChoose}>
              <option value="">Choose a subject…</option>
              {(choices?.subjects ?? []).map((s) => <option key={s} value={s}>{s}{hasTest(s) ? ' ✓ has a test' : ''}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Grade level
            <select value={segment} onChange={(e) => { setSegment(e.target.value); setResult(null); }} className={`${selectClass} mt-1 w-full`} disabled={letThemChoose}>
              {[...(choices?.segments ?? []), ...(segment && !(choices?.segments ?? []).includes(segment) ? [segment] : [])].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>

        {mustChoose && subject && current?.state === 'ready' && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><CheckCircle2 className="h-4 w-4" /> The {subject} test is ready for this grade level.</p>
        )}
        {mustChoose && subject && current?.state === 'missing' && (
          <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-950">
            <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {current.message}</p>
            <Link href={createHref} className={buttonClass('primary', 'sm')}>Create the {subject} AI test</Link>
          </div>
        )}

        {unresolved && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={letThemChoose} onChange={(e) => { setLetThemChoose(e.target.checked); setResult(null); }} className="accent-indigo-600" />
            Let the teacher choose their own subject when they open the link
          </label>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy()} disabled={busy || !canSend} className={buttonClass('secondary')}><Copy className="h-4 w-4" /> Copy the message</button>
          {candidate.phone && <button type="button" onClick={() => void whatsapp()} disabled={busy || !canSend} className={buttonClass('primary')}><Send className="h-4 w-4" /> Send on WhatsApp</button>}
        </div>
        {result && <p role="status" className={`text-sm font-semibold ${result.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{result.text}</p>}
      </div>
    </div>
  );
}
