'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ClipboardCheck, Loader2, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, Card, CardHeader, EmptyState, PageHeader, ProgressBar, SaveBar, buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import { OnboardingChecklist, startTeacherOnboarding } from '@/components/admin/CandidateOnboardingPanel';
import { canEdit, isAdmin, isManagement } from '@/lib/permissions';
import { managementHas } from '@/lib/capabilities';
import { OWNERS, OWNER_LABELS, STATUS_LABELS, isOverdue, progress, type OnboardingProgress, type OnboardingStatus } from '@/lib/onboarding';
import type { CandidateOnboarding, OnboardingStep, OnboardingTemplate } from '@/lib/types';

interface Teacher {
  id: string;
  name: string;
  subject: string;
  segment: string;
  campus: string;
  joined_at: string;
  status: OnboardingStatus;
  onboarding: CandidateOnboarding | null;
  progress: OnboardingProgress;
}

type Tab = 'board' | 'setup';
type Filter = 'active' | 'onboarded' | 'all';

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

const EXAMPLE = `On the joining day IT gives a school email ID and HR issues the ID card. Within the first week the teacher reads and signs the staff policy handbook, HR collects certificates and ID proof, and accounts takes bank details for payroll. The principal gives the timetable and classes on day two and assigns a mentor. HR does a check-in at the end of the first week.`;

const CAPTURE_LABELS: Record<OnboardingStep['capture'], string> = { none: 'Nothing', text: 'A short note', file: 'A file or photo' };

const newStepId = () => `step_${Math.random().toString(36).slice(2, 10)}`;

/** Onboarding for teachers who have joined: the board of checklists, and the school's checklist setup. */
export default function OnboardingPage() {
  const { schoolId, school, user, toast } = useAdmin();
  const role = user?.role;
  const canTick = canEdit(role);
  const canSetup = isAdmin(role) || (isManagement(role) && managementHas(school, 'settings'));

  const [tab, setTab] = useState<Tab>('board');
  const [teachers, setTeachers] = useState<Teacher[] | null>(null);
  const [templateReady, setTemplateReady] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/onboarding?school_id=${encodeURIComponent(schoolId)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load onboarding.');
      setTeachers(d.teachers);
      setTemplateReady(d.template_ready);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load onboarding.');
    }
  }, [schoolId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (new URLSearchParams(window.location.search).get('tab') === 'setup') setTab('setup');
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader title="Onboarding" description="Every teacher who has joined goes through your school's checklist. When all steps are done, they are onboarded." />

      <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {(['board', 'setup'] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${tab === t ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            {t === 'board' ? 'Board' : 'Checklist setup'}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-rose-700">{error}</p>}

      {tab === 'board' ? (
        <Board teachers={teachers} templateReady={templateReady} canTick={canTick} canSetup={canSetup} onSetup={() => setTab('setup')} onReload={load} setTeachers={setTeachers} />
      ) : (
        <Setup canSetup={canSetup} onSaved={() => { void load(); toast('Checklist saved. New joiners get it from now on.', 'success'); }} />
      )}
    </div>
  );
}

function Board({ teachers, templateReady, canTick, canSetup, onSetup, onReload, setTeachers }: {
  teachers: Teacher[] | null;
  templateReady: boolean;
  canTick: boolean;
  canSetup: boolean;
  onSetup: () => void;
  onReload: () => Promise<void>;
  setTeachers: React.Dispatch<React.SetStateAction<Teacher[] | null>>;
}) {
  const { schoolId, toast } = useAdmin();
  const [filter, setFilter] = useState<Filter>('active');
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState('');

  const counts = useMemo(() => ({
    active: (teachers ?? []).filter((t) => t.status !== 'onboarded').length,
    onboarded: (teachers ?? []).filter((t) => t.status === 'onboarded').length,
    all: (teachers ?? []).length,
  }), [teachers]);

  if (!teachers) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  if (!templateReady && teachers.every((t) => !t.onboarding)) {
    return (
      <Card>
        <EmptyState
          Icon={ClipboardCheck}
          title="No onboarding checklist yet"
          description={canSetup
            ? 'Describe what happens when a teacher joins your school, in your own words. The AI turns it into a checklist you can change.'
            : 'The school admin has not set up the onboarding checklist yet. Ask them to set it up.'}
          action={canSetup ? <button type="button" className={buttonClass('primary')} onClick={onSetup}>Set up the checklist</button> : undefined}
        />
      </Card>
    );
  }

  const shown = teachers.filter((t) => filter === 'all' || (filter === 'onboarded' ? t.status === 'onboarded' : t.status !== 'onboarded'));
  const open = teachers.find((t) => t.id === openId) ?? null;

  const updateOne = (id: string, onboarding: CandidateOnboarding) => {
    setTeachers((list) => (list ?? []).map((t) => {
      if (t.id !== id) return t;
      const p = progress(onboarding);
      return { ...t, onboarding, progress: p, status: p.onboarded ? 'onboarded' : 'in_progress' };
    }));
  };

  const start = async (t: Teacher) => {
    setStarting(t.id);
    try {
      const o = await startTeacherOnboarding(schoolId, t.id, toast);
      if (o) { updateOne(t.id, o); setOpenId(t.id); }
    } finally { setStarting(''); }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {([['active', 'In progress'], ['onboarded', 'Onboarded'], ['all', 'All']] as [Filter, string][]).map(([f, label]) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`px-3 py-1.5 rounded-full border text-sm font-medium ${filter === f ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
          >
            {label} <span className="opacity-70">{counts[f]}</span>
          </button>
        ))}
        <button type="button" className={`${buttonClass('ghost', 'sm')} ml-auto`} onClick={() => void onReload()}>Refresh</button>
      </div>

      {shown.length === 0 ? (
        <Card>
          <EmptyState
            Icon={ClipboardCheck}
            title={teachers.length === 0 ? 'No one has joined yet' : filter === 'onboarded' ? 'No one is onboarded yet' : 'Everyone is onboarded'}
            description={teachers.length === 0 ? 'When a selected teacher is marked as joined, they show up here with your checklist.' : undefined}
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((t) => <TeacherCard key={t.id} t={t} canStart={canTick && templateReady} starting={starting === t.id} onStart={() => void start(t)} onOpen={() => setOpenId(t.id)} />)}
        </div>
      )}

      {open && open.onboarding && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Onboarding for ${open.name}`}>
          <button type="button" className="absolute inset-0 bg-slate-900/30" aria-label="Close" onClick={() => setOpenId(null)} />
          <div className="relative w-full max-w-xl h-full bg-white shadow-xl overflow-y-auto p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-slate-900 truncate">{open.name}</h2>
                <p className="text-sm text-slate-500">{[open.subject, open.campus].filter(Boolean).join(' · ')} · Joined {fmtDay(open.joined_at)}</p>
              </div>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setOpenId(null)} aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4 space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">{open.progress.done} of {open.progress.total} done</span>
                {open.status === 'onboarded' ? <Badge tone="emerald">Onboarded</Badge> : open.progress.overdue > 0 ? <Badge tone="rose">{open.progress.overdue} overdue</Badge> : null}
              </div>
              <ProgressBar percent={open.progress.percent} tone={open.status === 'onboarded' ? 'emerald' : 'indigo'} />
            </div>
            <div className="mt-3">
              <OnboardingChecklist candidateId={open.id} onboarding={open.onboarding} canTick={canTick} onChange={(o) => updateOne(open.id, o)} />
            </div>
            <Link href={`/admin/candidates/${encodeURIComponent(open.id)}`} className={`${buttonClass('secondary', 'sm')} mt-4`}>Open profile</Link>
          </div>
        </div>
      )}
    </>
  );
}

function TeacherCard({ t, canStart, starting, onStart, onOpen }: { t: Teacher; canStart: boolean; starting: boolean; onStart: () => void; onOpen: () => void }) {
  const pending = t.onboarding?.steps.filter((s) => !s.done_at) ?? [];
  const overdueSteps = pending.filter((s) => isOverdue(s));
  const owners = [...new Set(pending.map((s) => s.owner))];
  const head = (
    <div className="min-w-0">
      <p className="font-semibold text-slate-900 truncate">{t.name}</p>
      <p className="text-xs text-slate-500 truncate">{[t.subject, t.campus].filter(Boolean).join(' · ') || '—'}</p>
      <p className="text-xs text-slate-500">Joined {fmtDay(t.joined_at)}</p>
    </div>
  );

  if (!t.onboarding) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-start justify-between gap-2">{head}<Badge tone="slate">{STATUS_LABELS.not_started}</Badge></div>
        {canStart ? (
          <button type="button" className={buttonClass('primary', 'sm')} disabled={starting} onClick={onStart}>{starting ? 'Starting…' : 'Start onboarding'}</button>
        ) : (
          <p className="text-xs text-slate-500">Onboarding has not started.</p>
        )}
      </div>
    );
  }

  return (
    <button type="button" onClick={onOpen} className="text-left bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 hover:border-indigo-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      <div className="flex items-start justify-between gap-2">
        {head}
        {t.status === 'onboarded' ? <Badge tone="emerald">Onboarded</Badge> : <Badge tone="indigo">{STATUS_LABELS.in_progress}</Badge>}
      </div>
      <div className="space-y-1">
        <p className="text-xs font-medium text-slate-600">{t.progress.done} of {t.progress.total}</p>
        <ProgressBar percent={t.progress.percent} tone={t.status === 'onboarded' ? 'emerald' : 'indigo'} />
      </div>
      {overdueSteps.length > 0 && (
        <ul className="space-y-0.5">
          {overdueSteps.slice(0, 3).map((s) => <li key={s.id} className="text-xs text-rose-700 truncate">Overdue: {s.title}</li>)}
          {overdueSteps.length > 3 && <li className="text-xs text-rose-700">and {overdueSteps.length - 3} more</li>}
        </ul>
      )}
      {owners.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {owners.map((o) => <Badge key={o} tone="slate">{OWNER_LABELS[o] ?? o}</Badge>)}
        </div>
      )}
    </button>
  );
}

function Setup({ canSetup, onSaved }: { canSetup: boolean; onSaved: () => void }) {
  const { schoolId, toast } = useAdmin();
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState<OnboardingTemplate | null>(null);
  const [defaults, setDefaults] = useState<OnboardingStep[]>([]);
  const [prompt, setPrompt] = useState('');
  const [steps, setSteps] = useState<OnboardingStep[]>([]);
  const [dirty, setDirty] = useState(false);
  const [making, setMaking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const r = await fetch(`/api/onboarding/template?school_id=${encodeURIComponent(schoolId)}`);
      const d = await r.json().catch(() => ({}));
      if (!live) return;
      if (!r.ok) { toast(d.error || 'Could not load the checklist.', 'error'); return; }
      setSaved(d.template);
      setDefaults(d.default_steps ?? []);
      setPrompt(d.template?.prompt ?? '');
      setSteps(d.template?.steps ?? []);
      setLoaded(true);
    })();
    return () => { live = false; };
  }, [schoolId, toast]);

  const change = (next: OnboardingStep[]) => { setSteps(next); setDirty(true); };
  const edit = (i: number, patch: Partial<OnboardingStep>) => change(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };

  const make = async () => {
    setMaking(true);
    setNote('');
    try {
      const r = await fetch('/api/onboarding/template', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, prompt }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'Could not make the checklist.', 'error'); return; }
      change(d.steps);
      if (d.note) setNote(d.note);
      else toast('Checklist made. Look it over, change anything, then save.', 'success');
    } finally { setMaking(false); }
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await fetch('/api/onboarding/template', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, prompt, steps }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'Could not save the checklist.', 'error'); return; }
      setSaved(d.template);
      setSteps(d.template.steps);
      setDirty(false);
      onSaved();
    } finally { setSaving(false); }
  };

  if (!loaded) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  if (!canSetup) {
    return (
      <Card>
        <CardHeader title="Your onboarding checklist" description="Only the school admin can change it." />
        {saved && saved.steps.length > 0 ? (
          <ol className="list-decimal pl-5 space-y-1.5">
            {saved.steps.map((s) => (
              <li key={s.id} className="text-sm text-slate-800">
                {s.title} <span className="text-slate-500">· {OWNER_LABELS[s.owner]} · {s.due_days === 0 ? 'joining day' : `within ${s.due_days} ${s.due_days === 1 ? 'day' : 'days'}`}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-slate-500">No checklist yet. Ask the school admin to set it up.</p>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Describe your onboarding process in your own words" description="Who does what when a teacher joins, and by when. The AI turns it into a checklist you can change before saving." />
        <textarea className={inputClass} rows={6} value={prompt} maxLength={3000} placeholder={EXAMPLE} aria-label="Your onboarding process" onChange={(e) => { setPrompt(e.target.value); setDirty(true); }} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass('primary')} disabled={making || prompt.trim().length < 10} onClick={make}>
            {making ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {making ? 'Making…' : 'Make checklist with AI'}
          </button>
          {steps.length === 0 && defaults.length > 0 && (
            <button type="button" className={buttonClass('secondary')} onClick={() => { change(defaults.map((s) => ({ ...s }))); }}>Start from a standard checklist</button>
          )}
        </div>
        {note && <p className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">{note}</p>}
        {steps.length > 0 && <p className="mt-3 text-xs text-slate-500">Making a new checklist replaces the steps below.</p>}
      </Card>

      <Card>
        <CardHeader
          title="Checklist"
          description={saved ? `Saved ${fmtDay(saved.updated_at)}${saved.updated_by ? ` by ${saved.updated_by.name}` : ''}. Changes apply to teachers who start onboarding after you save.` : 'Not saved yet.'}
        />
        {steps.length === 0 ? (
          <p className="text-sm text-slate-500">No steps yet. Make them with AI above, or add them one by one.</p>
        ) : (
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <span className="mt-2.5 text-xs font-semibold text-slate-400 w-5 shrink-0">{i + 1}.</span>
                  <input className={inputClass} value={s.title} maxLength={80} placeholder="What needs doing" aria-label={`Step ${i + 1} name`} onChange={(e) => edit(i, { title: e.target.value })} />
                  <div className="flex shrink-0">
                    <button type="button" className={buttonClass('ghost', 'sm')} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="w-4 h-4" /></button>
                    <button type="button" className={buttonClass('ghost', 'sm')} disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="w-4 h-4" /></button>
                    <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => change(steps.filter((_, j) => j !== i))} aria-label="Delete step"><Trash2 className="w-4 h-4 text-rose-600" /></button>
                  </div>
                </div>
                <div className="pl-7 flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-500 flex items-center gap-1.5">Who
                    <select className={`${selectClass} !py-1.5`} value={s.owner} onChange={(e) => edit(i, { owner: e.target.value as OnboardingStep['owner'] })}>
                      {OWNERS.map((o) => <option key={o} value={o}>{OWNER_LABELS[o]}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-slate-500 flex items-center gap-1.5">Days after joining
                    <input type="number" min={0} max={90} className={`${inputClass} !py-1.5 !w-20`} value={s.due_days} onChange={(e) => edit(i, { due_days: Math.max(0, Math.min(90, Math.round(Number(e.target.value) || 0))) })} />
                  </label>
                  <label className="text-xs text-slate-500 flex items-center gap-1.5">What to record
                    <select className={`${selectClass} !py-1.5`} value={s.capture} onChange={(e) => edit(i, { capture: e.target.value as OnboardingStep['capture'] })}>
                      {(Object.keys(CAPTURE_LABELS) as OnboardingStep['capture'][]).map((c) => <option key={c} value={c}>{CAPTURE_LABELS[c]}</option>)}
                    </select>
                  </label>
                  {s.capture !== 'none' && (
                    <input className={`${inputClass} !py-1.5 !w-56`} value={s.capture_label ?? ''} maxLength={60} placeholder={s.capture === 'text' ? 'e.g. Email ID given' : 'e.g. Signed copy'} aria-label="What to record" onChange={(e) => edit(i, { capture_label: e.target.value })} />
                  )}
                </div>
                <div className="pl-7">
                  <input className={`${inputClass} !py-1.5`} value={s.description ?? ''} maxLength={300} placeholder="Details (optional)" aria-label="Details" onChange={(e) => edit(i, { description: e.target.value })} />
                </div>
              </li>
            ))}
          </ol>
        )}
        <button
          type="button"
          className={`${buttonClass('secondary', 'sm')} mt-3`}
          disabled={steps.length >= 20}
          onClick={() => change([...steps, { id: newStepId(), title: '', owner: 'HR', due_days: 1, capture: 'none' }])}
        >
          <Plus className="w-4 h-4" /> Add step
        </button>
        <SaveBar onSave={save} saving={saving} dirty={dirty} label="Save checklist" />
      </Card>
    </div>
  );
}
