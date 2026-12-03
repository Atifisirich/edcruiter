'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardCheck, ExternalLink, Loader2, Paperclip, StickyNote } from 'lucide-react';
import { useAdmin } from './adminContext';
import { Badge, Card, CardHeader, ProgressBar, buttonClass, inputClass } from './ui';
import { canEdit } from '@/lib/permissions';
import { OWNER_LABELS, isOverdue, progress, type OnboardingProgress } from '@/lib/onboarding';
import type { Candidate, CandidateOnboarding, CandidateOnboardingStep } from '@/lib/types';

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

type Patch = { step_id: string; done?: boolean; value?: string; note?: string; file_url?: string };

/** Sends one step change and returns the saved checklist, or null after showing the error. */
export async function saveOnboardingStep(schoolId: string, candidateId: string, patch: Patch, toast: (m: string, k?: 'success' | 'error' | 'info') => void): Promise<{ onboarding: CandidateOnboarding; progress: OnboardingProgress } | null> {
  const r = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/onboarding`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ school_id: schoolId, ...patch }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { toast(d.error || 'That could not be saved.', 'error'); return null; }
  return d;
}

function StepRow({ step, candidateId, canTick, onSaved }: { step: CandidateOnboardingStep; candidateId: string; canTick: boolean; onSaved: (o: CandidateOnboarding) => void }) {
  const { schoolId, toast } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState(step.value ?? '');
  const [note, setNote] = useState(step.note ?? '');
  const [link, setLink] = useState('');
  const [showNote, setShowNote] = useState(!!step.note);
  const fileRef = useRef<HTMLInputElement>(null);
  const done = !!step.done_at;
  const late = isOverdue(step);

  const send = async (patch: Omit<Patch, 'step_id'>, okMessage?: string) => {
    setBusy(true);
    try {
      const d = await saveOnboardingStep(schoolId, candidateId, { step_id: step.id, ...patch }, toast);
      if (d) {
        onSaved(d.onboarding);
        if (d.onboarding.completed_at && patch.done) toast('All steps done. Onboarded.', 'success');
        else if (okMessage) toast(okMessage, 'success');
      }
    } finally { setBusy(false); }
  };

  const tick = () => {
    const extra: Omit<Patch, 'step_id'> = {};
    if (!done && step.capture === 'text' && value.trim() !== (step.value ?? '')) extra.value = value;
    void send({ done: !done, ...extra });
  };

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('school_id', schoolId);
      form.append('file', file);
      const r = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/onboarding/file`, { method: 'POST', body: form });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'The file could not be uploaded.', 'error'); return; }
      const saved = await saveOnboardingStep(schoolId, candidateId, { step_id: step.id, file_url: d.url }, toast);
      if (saved) { onSaved(saved.onboarding); toast('File saved.', 'success'); }
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <li className={`py-3 flex gap-3 ${done ? 'opacity-90' : ''}`}>
      <button
        type="button"
        onClick={tick}
        disabled={!canTick || busy}
        aria-pressed={done}
        aria-label={done ? `Mark "${step.title}" not done` : `Mark "${step.title}" done`}
        className={`mt-0.5 w-6 h-6 shrink-0 rounded-md border-2 flex items-center justify-center transition-colors disabled:cursor-not-allowed ${done ? 'bg-emerald-500 border-emerald-500 text-white' : 'bg-white border-slate-300 hover:border-indigo-500'}`}
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" /> : done ? <CheckCircle2 className="w-4 h-4" /> : null}
      </button>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-medium ${done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{step.title}</span>
          <Badge tone="slate">{OWNER_LABELS[step.owner] ?? step.owner}</Badge>
          {done ? null : late ? <Badge tone="rose">Overdue · was due {fmtDay(step.due_at)}</Badge> : <span className="text-xs text-slate-500">Due {fmtDay(step.due_at)}</span>}
        </div>
        {step.description && <p className="text-xs text-slate-500">{step.description}</p>}

        {step.capture === 'text' && (
          <input
            className={`${inputClass} !py-1.5 max-w-md`}
            value={value}
            disabled={!canTick}
            placeholder={step.capture_label || 'What was given'}
            aria-label={step.capture_label || 'What was given'}
            maxLength={300}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => { if (value.trim() !== (step.value ?? '')) void send({ value }, 'Saved.'); }}
          />
        )}

        {step.capture === 'file' && (
          <div className="flex flex-wrap items-center gap-2">
            {step.file_url && (
              <a href={step.file_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline">
                <ExternalLink className="w-3.5 h-3.5" /> {step.capture_label || 'Open file'}
              </a>
            )}
            {canTick && (
              <>
                <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
                <button type="button" className={buttonClass('secondary', 'sm')} disabled={busy} onClick={() => fileRef.current?.click()}>
                  <Paperclip className="w-3.5 h-3.5" /> {step.file_url ? 'Replace file' : `Upload ${step.capture_label ? step.capture_label.toLowerCase() : 'file'}`}
                </button>
                <input
                  className={`${inputClass} !py-1.5 max-w-xs`}
                  value={link}
                  placeholder="or paste a link"
                  aria-label="Link to the file"
                  onChange={(e) => setLink(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && link.trim()) { void send({ file_url: link.trim() }, 'Link saved.'); setLink(''); } }}
                  onBlur={() => { if (link.trim()) { void send({ file_url: link.trim() }, 'Link saved.'); setLink(''); } }}
                />
              </>
            )}
          </div>
        )}

        {showNote ? (
          <textarea
            className={`${inputClass} !py-1.5 max-w-md`}
            rows={2}
            value={note}
            disabled={!canTick}
            placeholder="Note"
            aria-label="Note"
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => { if (note.trim() !== (step.note ?? '')) void send({ note }, 'Note saved.'); }}
          />
        ) : canTick ? (
          <button type="button" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800" onClick={() => setShowNote(true)}>
            <StickyNote className="w-3.5 h-3.5" /> Add a note
          </button>
        ) : null}

        {done && step.done_at && (
          <p className="text-xs text-emerald-700">Done{step.done_by ? ` by ${step.done_by.name}` : ''}, {fmtDay(step.done_at)}</p>
        )}
      </div>
    </li>
  );
}

/** The ticking list for one teacher. Used on the onboarding board and on the candidate profile. */
export function OnboardingChecklist({ candidateId, onboarding, canTick, onChange }: { candidateId: string; onboarding: CandidateOnboarding; canTick: boolean; onChange: (o: CandidateOnboarding) => void }) {
  return (
    <ul className="divide-y divide-slate-100">
      {onboarding.steps.map((s) => (
        <StepRow key={s.id} step={s} candidateId={candidateId} canTick={canTick} onSaved={onChange} />
      ))}
    </ul>
  );
}

/** Start onboarding for a joined teacher. Returns the new checklist, or null after showing the error. */
export async function startTeacherOnboarding(schoolId: string, candidateId: string, toast: (m: string, k?: 'success' | 'error' | 'info') => void): Promise<CandidateOnboarding | null> {
  const r = await fetch(`/api/candidates/${encodeURIComponent(candidateId)}/onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ school_id: schoolId }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { toast(d.error || 'Onboarding could not be started.', 'error'); return null; }
  toast('Onboarding started.', 'success');
  return d.onboarding;
}

/** Onboarding on a teacher's profile. Shows nothing until the teacher is marked joined. */
export default function CandidateOnboardingPanel({ candidate }: { candidate: Pick<Candidate, 'id' | 'joined_at' | 'onboarding'> }) {
  const { schoolId, user, toast } = useAdmin();
  const canTick = canEdit(user?.role);
  const [onboarding, setOnboarding] = useState<CandidateOnboarding | null>(candidate.onboarding ?? null);
  const [templateReady, setTemplateReady] = useState<boolean | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/candidates/${encodeURIComponent(candidate.id)}/onboarding?school_id=${encodeURIComponent(schoolId)}`);
    if (!r.ok) return;
    const d = await r.json();
    setOnboarding(d.onboarding);
    setTemplateReady(d.template_ready);
  }, [candidate.id, schoolId]);

  useEffect(() => {
    if (!candidate.joined_at) return;
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [candidate.joined_at, load]);

  if (!candidate.joined_at) return null;
  const p = progress(onboarding);

  const start = async () => {
    setStarting(true);
    try {
      const o = await startTeacherOnboarding(schoolId, candidate.id, toast);
      if (o) setOnboarding(o);
    } finally { setStarting(false); }
  };

  return (
    <Card>
      <CardHeader
        title="Onboarding"
        description={onboarding ? `${p.done} of ${p.total} steps done` : `Joined ${fmtDay(candidate.joined_at)}`}
        action={
          <div className="flex items-center gap-2">
            {onboarding && (p.onboarded ? <Badge tone="emerald">Onboarded</Badge> : p.overdue > 0 ? <Badge tone="rose">{p.overdue} overdue</Badge> : <Badge tone="indigo">In progress</Badge>)}
            <Link href="/admin/onboarding" className={buttonClass('ghost', 'sm')}>All onboarding</Link>
          </div>
        }
      />
      {onboarding ? (
        <>
          <ProgressBar percent={p.percent} tone={p.onboarded ? 'emerald' : 'indigo'} />
          <div className="mt-2">
            <OnboardingChecklist candidateId={candidate.id} onboarding={onboarding} canTick={canTick} onChange={setOnboarding} />
          </div>
        </>
      ) : templateReady === false ? (
        <p className="text-sm text-slate-500">
          <ClipboardCheck className="inline w-4 h-4 mr-1 -mt-0.5" />
          Your school has no onboarding checklist yet. <Link href="/admin/onboarding?tab=setup" className="text-indigo-700 font-semibold hover:underline">Set it up</Link>.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-500">Onboarding has not started for this teacher.</p>
          {canTick && templateReady && (
            <button type="button" className={buttonClass('primary', 'sm')} disabled={starting} onClick={start}>
              {starting ? 'Starting…' : 'Start onboarding'}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
