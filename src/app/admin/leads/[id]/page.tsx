'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft, CheckCircle2, ChevronDown, Download, Loader2, Merge, MessageCircle, Pause, PhoneCall, Play, RotateCcw, Save, Settings2, Sparkles, Upload, UserCheck, UserX, X,
} from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { buttonClass } from '@/components/admin/ui';
import ScreeningSetup from '@/components/admin/leads/ScreeningSetup';
import LeadUploadDialog from '@/components/admin/leads/LeadUploadDialog';
import Registrations, { RegistrationBadges, type RegistrationData, type RegistrationStep } from '@/components/teacherAccounts/Registrations';
import type { LeadList, LeadStatus } from '@/lib/types';
import { formatDay } from '@/lib/dates';
import { reachedStep, reasonGroup, reasonHeading, reasonGroups } from '@/lib/leadLists';
import { TAG_PLACEHOLDERS } from '@/lib/leadMessage';
import TemplateComposer from '@/components/admin/whatsapp/TemplateComposer';
import type { WaTemplate } from '@/lib/whatsappTemplates';
import { useCallingReport } from '@/components/admin/callingReport/SpendStrip';

type Row = { id: string; name: string; phone: string; email: string; subject: string; status: LeadStatus; status_label: string; reason?: string; evidence?: string; invited?: boolean; summary?: string; called_at?: string; added_at?: string; calls: number; answers?: { q: string; a: string }[] };
type Report = { total: number; waiting: number; calling: number; good_fit: number; moved: number; invited: number; needs_look: number; set_aside: number; answered: number; called: number; reasons: { key: string; text: string; count: number; status: 'set_aside' | 'needs_look' }[]; spent_inr: number; minutes: number; progress: number };
type View = { list: LeadList; rows: Row[]; report: Report; estimate: { calls: number; cost_inr: number; hours: number; days: number }; price_per_min_inr: number; mode: 'live' | 'demo' };

type Tab = 'good' | 'look' | 'aside' | 'queue' | 'all' | 'reg_link' | 'reg_registered' | 'reg_started' | 'reg_completed';
/** `stage` is how far a person moved to Candidates has got with registering (none for anyone else). */
const regTab = (step: RegistrationStep) => (s: LeadStatus, stage?: string) => s === 'moved' && reachedStep(stage, step);
const TABS: { key: Tab; label: string; match: (s: LeadStatus, stage?: string) => boolean; reg?: RegistrationStep }[] = [
  { key: 'good', label: 'Good fits', match: (s) => s === 'moved' || s === 'good_fit' },
  { key: 'look', label: 'Need a look', match: (s) => s === 'needs_look' },
  { key: 'aside', label: 'Set aside', match: (s) => s === 'set_aside' },
  { key: 'queue', label: 'Still to call', match: (s) => s === 'waiting' || s === 'calling' },
  { key: 'all', label: 'Everyone', match: () => true },
  { key: 'reg_link', label: 'Link sent', match: regTab('link'), reg: 'link' },
  { key: 'reg_registered', label: 'Registered', match: regTab('registered'), reg: 'registered' },
  { key: 'reg_started', label: 'Test started', match: regTab('started'), reg: 'started' },
  { key: 'reg_completed', label: 'Test completed', match: regTab('completed'), reg: 'completed' },
];
const REG_TAB: Record<RegistrationStep, Tab> = { link: 'reg_link', registered: 'reg_registered', started: 'reg_started', completed: 'reg_completed' };
const PILL: Record<LeadStatus, string> = {
  moved: 'bg-emerald-100 text-emerald-800', good_fit: 'bg-emerald-100 text-emerald-800', needs_look: 'bg-amber-100 text-amber-900',
  set_aside: 'bg-slate-200 text-slate-700', waiting: 'bg-slate-100 text-slate-600', calling: 'bg-indigo-100 text-indigo-800',
};

function Metric({ value, label, tone, hint }: { value: string | number; label: string; tone: string; hint?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <p className={`text-3xl font-black tracking-tight ${tone}`}>{value}</p>
      <p className="text-sm font-semibold text-slate-700">{label}</p>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** One lead list: set up the screening, then watch the results come in and act on them. */
export default function LeadListPage() {
  const { id } = useParams<{ id: string }>();
  const { schoolId, toast } = useAdmin();
  const [view, setView] = useState<View | null>(null);
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [others, setOthers] = useState<{ id: string; name: string; status: string }[]>([]);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<Tab>('good');
  // The tab is kept in the address, so coming back from a candidate's report lands on the same tab.
  useEffect(() => {
    const start = window.setTimeout(() => {
      const t = new URLSearchParams(window.location.search).get('tab');
      const found = TABS.find((x) => x.key === t);
      if (found) setTab(found.key);
    }, 0);
    return () => window.clearTimeout(start);
  }, []);
  const pickTab = (key: Tab) => {
    setTab(key);
    setPicked(new Set());
    setGroup('');
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState(window.history.state, '', url);
  };
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Need a look and Set aside are worked through one reason at a time.
  const [group, setGroup] = useState('');
  const [waOpen, setWaOpen] = useState(false);
  const [waTemplates, setWaTemplates] = useState<WaTemplate[] | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  // What calling each person has cost, all time.
  const { report: costs } = useCallingReport(schoolId, 'all', id);
  const [busy, setBusy] = useState('');
  const [adding, setAdding] = useState(false);
  const [upload, setUpload] = useState<{ added: number; skipped: { name: string; phone: string; why: string }[] } | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [more, setMore] = useState(false);
  // Kept apart from the view: loading the list returns it, the actions on the list do not.
  const [registrations, setRegistrations] = useState<RegistrationData | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/lead-lists/${encodeURIComponent(id)}?school_id=${encodeURIComponent(schoolId)}`);
    if (!r.ok) return;
    const d = await r.json();
    setView(d);
    setRegistrations(d.registrations ?? null);
  }, [id, schoolId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
      fetch(`/api/lead-lists?school_id=${encodeURIComponent(schoolId)}`).then((r) => r.json()).then((d) => {
        setTemplates(d.templates ?? []);
        setOthers((d.lists ?? []).filter((l: { id: string }) => l.id !== id));
      }).catch(() => {});
      try {
        const saved = sessionStorage.getItem(`lead-upload-${id}`);
        if (saved) { setUpload(JSON.parse(saved)); sessionStorage.removeItem(`lead-upload-${id}`); }
      } catch { /* not needed */ }
    }, 0);
    return () => clearTimeout(t);
  }, [load, id, schoolId]);

  // While calling, the numbers update every few seconds.
  const running = view?.list.status === 'running';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [running, load]);

  const stageOf = useCallback((rowId: string) => registrations?.people?.[rowId]?.stage, [registrations]);
  const tabRows = useMemo(() => (view ? view.rows.filter((r) => TABS.find((t) => t.key === tab)!.match(r.status, stageOf(r.id))) : []), [view, tab, stageOf]);
  const grouped = tab === 'look' || tab === 'aside';
  const groups = useMemo(() => (grouped ? reasonGroups(tabRows) : []), [grouped, tabRows]);
  const rows = useMemo(() => (grouped && group ? tabRows.filter((r) => reasonGroup(r.reason) === group) : tabRows), [grouped, group, tabRows]);
  // Need a look and Set aside show a plain heading per reason; the other tabs are one plain list.
  const sections = useMemo(() => {
    const shown = rows.slice(0, 300);
    if (!grouped) return [{ group: '', heading: null as ReturnType<typeof reasonHeading> | null, rows: shown }];
    return reasonGroups(shown).map((g) => ({ group: g.group, heading: reasonHeading(g.group), rows: shown.filter((r) => reasonGroup(r.reason) === g.group) }));
  }, [rows, grouped]);
  const pickedRows = rows.filter((r) => picked.has(r.id));
  const canMove = pickedRows.some((r) => r.status === 'good_fit');
  const canMoveBack = pickedRows.some((r) => r.status === 'good_fit' || r.status === 'moved');
  const canRecall = pickedRows.some((r) => r.status !== 'moved' && r.status !== 'calling');

  const openWhatsApp = async () => {
    setWaOpen(true);
    if (waTemplates) return;
    const r = await fetch(`/api/whatsapp/templates?school_id=${encodeURIComponent(schoolId)}`).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setWaTemplates(d.templates ?? []);
    setWaError(d.error ?? (r ? null : 'Could not load the templates.'));
  };

  const act = async (action: string, body: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      const r = await fetch(`/api/lead-lists/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, action, ...body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'Could not do that.', 'error'); return; }
      setView(d);
      if (action === 'save_template') toast('Saved. Pick it next time under “Who are you looking for?”.', 'success');
      if (action === 'merge') { toast('Lists merged.', 'success'); void load(); }
    } finally { setBusy(''); setMore(false); }
  };

  const bulk = async (action: 'to_good_fit' | 'move' | 'move_back' | 'set_aside' | 'recall' | 'decline' | 'whatsapp', extra: Record<string, unknown> = {}, onlyIds?: string[]): Promise<boolean> => {
    const ids = onlyIds ?? pickedRows.map((r) => r.id);
    if (!ids.length) return false;
    if (action === 'move' && ids.length > 5 && !window.confirm(`Move ${ids.length} people into Candidates${list?.on_good_fit === 'move_and_invite' ? ' and send each of them the test link' : ''}?`)) return false;
    if (action === 'move_back' && !window.confirm(`Move ${ids.length} ${ids.length === 1 ? 'person' : 'people'} back to Need a look? Nothing is deleted. A test link already sent cannot be taken back.`)) return false;
    if (action === 'decline' && !window.confirm(`Send a polite “not this time” message to ${ids.length} ${ids.length === 1 ? 'person' : 'people'}? Each is told once.`)) return false;
    setBusy(action);
    try {
      const r = await fetch(`/api/lead-lists/${id}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school_id: schoolId, action, lead_ids: ids, ...extra }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'Could not do that.', 'error'); return false; }
      toast(d.message, 'success');
      setView(d.view);
      setPicked(new Set());
      void load();
      return true;
    } finally { setBusy(''); }
  };

  if (!view) return <div className="space-y-4"><div className="h-10 w-64 rounded-xl bg-slate-100 animate-pulse" /><div className="h-64 rounded-3xl bg-slate-100 animate-pulse" /></div>;
  const { list, report } = view;
  const waiting = report.waiting + report.calling;
  const showSetup = !list.setup || editing || (list.status === 'setup' && !list.started_at);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/admin/leads" className="text-xs font-bold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"><ArrowLeft className="w-3.5 h-3.5" /> Lead screening</Link>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">{list.name}</h1>
          <p className="text-sm text-slate-500">{report.total} {report.total === 1 ? 'lead' : 'leads'}{list.setup ? <> · Good fit: <span className="text-slate-800 font-medium">{list.setup.good_fit}</span></> : ''}</p>
        </div>
        {!showSetup && (
          <div className="flex flex-wrap items-center gap-2">
            {list.status === 'running' ? (
              <button type="button" onClick={() => void act('pause')} disabled={!!busy} className={buttonClass('secondary')}><Pause className="w-4 h-4" /> Pause calls</button>
            ) : waiting > 0 && (
              <button type="button" onClick={() => void act('resume')} disabled={!!busy} className={buttonClass('primary')}><Play className="w-4 h-4" /> {list.started_at ? 'Resume calls' : 'Start calls'}</button>
            )}
            {list.setup && (
              <button type="button" onClick={() => { if (list.status === 'running') toast('Pause the calls first, then change what is screened.', 'error'); else setEditing(true); }} className={buttonClass('secondary')}><Settings2 className="w-4 h-4" /> What to screen</button>
            )}
            <button type="button" onClick={() => setAdding(true)} className={buttonClass('secondary')}><Upload className="w-4 h-4" /> Add people</button>
            <div className="relative">
              <button type="button" onClick={() => setMore((m) => !m)} className={buttonClass('ghost')} aria-expanded={more}>More <ChevronDown className="w-4 h-4" /></button>
              {more && (
                <div className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 z-20 text-sm">
                  {list.status !== 'running' && <button type="button" onClick={() => { setEditing(true); setMore(false); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2"><Settings2 className="w-4 h-4" /> Change the screening</button>}
                  <button type="button" onClick={() => { const n = window.prompt('Name for this saved screening', list.setup?.good_fit.slice(0, 60)); if (n) void act('save_template', { name: n }); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2"><Save className="w-4 h-4" /> Save screening to reuse</button>
                  <a href={`/api/lead-lists/${id}/export?school_id=${encodeURIComponent(schoolId)}`} className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2"><Download className="w-4 h-4" /> Download as Excel (CSV)</a>
                  {others.filter((o) => o.status !== 'running').map((o) => (
                    <button key={o.id} type="button" onClick={() => { if (window.confirm(`Bring everyone from “${o.name}” into this list? That list is then removed; nobody is deleted.`)) void act('merge', { from_id: o.id }); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-50 flex items-center gap-2"><Merge className="w-4 h-4" /> Merge in “{o.name}”</button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {upload && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-950">
          <p className="font-bold flex items-center gap-2"><CheckCircle2 className="w-4 h-4" /> {upload.added} {upload.added === 1 ? 'person' : 'people'} added.{upload.skipped.length ? ` ${upload.skipped.length} skipped.` : ''}</p>
          {upload.skipped.length > 0 && (
            <>
              <button type="button" onClick={() => setShowSkipped((s) => !s)} className="text-xs font-bold underline mt-1 cursor-pointer">{showSkipped ? 'Hide' : 'See'} who was skipped and why</button>
              {showSkipped && (
                <ul className="mt-2 max-h-48 overflow-y-auto text-xs space-y-0.5">
                  {upload.skipped.map((s, i) => <li key={i}>{s.name} {s.phone && `(${s.phone})`}: {s.why}</li>)}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {showSetup ? (
        <ScreeningSetup
          schoolId={schoolId}
          list={list}
          waiting={waiting}
          estimate={view.estimate}
          templates={templates}
          mode={view.mode}
          onSaved={(v, started) => { setView(v as View); setEditing(false); setTab(started ? 'queue' : 'good'); if (started) toast('Screening started. Results appear here as calls finish.', 'success'); }}
          onCancel={list.setup ? () => setEditing(false) : undefined}
        />
      ) : (
        <>
          {list.status === 'running' && (
            <div className="rounded-2xl bg-indigo-600 text-white px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-2 font-bold"><PhoneCall className="w-4 h-4 animate-pulse" /> Calling now</span>
              <span>{report.calling} on a call · {report.waiting} waiting</span>
              {view.mode === 'demo' && <span className="text-indigo-100">Demo mode: no real calls</span>}
            </div>
          )}
          {list.note && <p className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-950">{list.note}</p>}

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Metric value={`${report.progress}%`} label="Screened" tone="text-indigo-600" hint={`${report.called} called · ${report.answered} picked up`} />
            <Metric value={report.good_fit} label="Good fits" tone="text-emerald-600" hint={`${report.moved} in Candidates${report.invited ? ` · ${report.invited} sent the test` : ''}`} />
            <Metric value={report.needs_look} label="Need a look" tone="text-amber-600" hint="Waiting for you" />
            <Metric value={report.set_aside} label="Set aside" tone="text-slate-500" hint="Kept, with the reason" />
            <Metric value={view.mode === 'demo' ? '₹0' : `₹${report.spent_inr.toLocaleString('en-IN')}`} label="Spent" tone="text-slate-900" hint={`${report.minutes} call minutes${view.mode !== 'demo' && report.good_fit ? ` · ₹${Math.round(report.spent_inr / report.good_fit).toLocaleString('en-IN')} per good fit` : ''}`} />
          </div>

          {report.reasons.length > 0 && (
            <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-black text-slate-900">Why people did not pass</h2>
              <ul className="space-y-2">
                {report.reasons.slice(0, 8).map((r) => {
                  const top = report.reasons[0].count || 1;
                  return (
                    <li key={`${r.status}|${r.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[16rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
                      <span className="text-slate-700 truncate">{r.text}</span>
                      <span className="hidden sm:block h-2.5 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full ${r.status === 'set_aside' ? 'bg-slate-400' : 'bg-amber-400'}`} style={{ width: `${Math.max(4, (r.count / top) * 100)}%` }} /></span>
                      <span className="font-black text-slate-900 tabular-nums">{r.count}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {registrations && Object.keys(registrations.people ?? {}).length > 0 && (
            <Registrations data={registrations} active={TABS.find((t) => t.key === tab)?.reg ?? null} onPick={(step) => { pickTab(REG_TAB[step]); }} />
          )}

          <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
            <div className="flex gap-1 overflow-x-auto px-3 pt-3 border-b border-slate-200" role="tablist">
              {TABS.filter((t) => !t.reg || (registrations && Object.keys(registrations.people ?? {}).length > 0)).map((t) => {
                const n = view.rows.filter((r) => t.match(r.status, stageOf(r.id))).length;
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => pickTab(t.key)}
                    className={`shrink-0 px-3 py-2 text-sm font-semibold border-b-2 -mb-px cursor-pointer ${tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                    {t.label} <span className="ml-1 text-xs text-slate-400">{n}</span>
                  </button>
                );
              })}
            </div>

            {groups.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 text-xs" aria-label="Filter by reason">
                <span className="text-slate-500 mr-1">Why:</span>
                <button type="button" onClick={() => { setGroup(''); setPicked(new Set()); }} aria-pressed={!group}
                  className={`rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${!group ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                  All <span className="text-slate-400">{tabRows.length}</span>
                </button>
                {groups.map((g) => (
                  <button key={g.group} type="button" onClick={() => { setGroup(g.group); setPicked(new Set()); }} aria-pressed={group === g.group}
                    className={`max-w-[18rem] truncate rounded-full border px-2.5 py-1 font-semibold cursor-pointer ${group === g.group ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`} title={g.group}>
                    {g.group} <span className="text-slate-400">{g.count}</span>
                  </button>
                ))}
              </div>
            )}

            {rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-sm">
                <button type="button" onClick={() => setPicked(pickedRows.length === rows.length ? new Set() : new Set(rows.map((r) => r.id)))} className="font-semibold text-slate-700 cursor-pointer">
                  {pickedRows.length === rows.length ? 'Clear' : `Select all ${rows.length}`}
                </button>
                {pickedRows.length > 0 && <span className="text-slate-500">{pickedRows.length} selected:</span>}
                {pickedRows.length > 0 && (tab === 'look' || tab === 'aside') && (
                  <button type="button" onClick={() => void bulk('to_good_fit')} disabled={!!busy} className={buttonClass('primary', 'sm')}><Sparkles className="w-4 h-4" /> Move to Good fits</button>
                )}
                {pickedRows.length > 0 && tab === 'good' && canMove && (
                  <button type="button" onClick={() => void bulk('move')} disabled={!!busy} className={buttonClass('primary', 'sm')}><UserCheck className="w-4 h-4" /> Move to Candidates</button>
                )}
                {pickedRows.length > 0 && tab === 'good' && canMoveBack && (
                  <button type="button" onClick={() => void bulk('move_back')} disabled={!!busy} className={buttonClass('secondary', 'sm')}><RotateCcw className="w-4 h-4" /> Back to Need a look</button>
                )}
                {pickedRows.length > 0 && (tab === 'look' || tab === 'queue') && (
                  <button type="button" onClick={() => void bulk('set_aside')} disabled={!!busy} className={buttonClass('secondary', 'sm')}><UserX className="w-4 h-4" /> Set aside</button>
                )}
                {pickedRows.length > 0 && tab !== 'queue' && canRecall && (
                  <button type="button" onClick={() => void bulk('recall')} disabled={!!busy} className={buttonClass('secondary', 'sm')}><PhoneCall className="w-4 h-4" /> Call again</button>
                )}
                {pickedRows.length > 0 && (
                  <button type="button" onClick={() => void openWhatsApp()} disabled={!!busy} className={buttonClass('secondary', 'sm')}><MessageCircle className="w-4 h-4" /> WhatsApp</button>
                )}
                {pickedRows.length > 0 && tab === 'aside' && (
                  <button type="button" onClick={() => void bulk('decline')} disabled={!!busy} className={buttonClass('ghost', 'sm')}>Send polite decline</button>
                )}
                {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-500" />}
              </div>
            )}

            {rows.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {tab === 'good' ? 'Good fits appear here as calls finish, and when you move someone here from Need a look or Set aside. Move them to Candidates from here.' : tab === 'look' ? 'Nobody needs a look right now.' : tab === 'aside' ? 'Nobody set aside yet.' : TABS.find((t) => t.key === tab)?.reg ? 'Nobody has got this far yet.' : 'Nobody left to call.'}
              </p>
            ) : (
              <div>
                {sections.map((sec) => (
                  <div key={sec.group || 'all'}>
                    {sec.heading && (
                      <div className="px-4 py-2.5 bg-amber-50/60 border-y border-slate-100">
                        <p className="text-sm font-bold text-slate-900">{sec.heading.title} <span className="text-xs font-semibold text-slate-500">· {sec.rows.length}</span></p>
                        {sec.heading.help && <p className="text-xs text-slate-600">{sec.heading.help}</p>}
                      </div>
                    )}
                    <ul className="divide-y divide-slate-100">
                {sec.rows.map((r) => (
                  <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                    {(
                      <input type="checkbox" checked={picked.has(r.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })}
                        className="mt-1.5 w-4 h-4 accent-indigo-600" aria-label={`Select ${r.name}`} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link href={`/admin/candidates/${r.id}?from=${encodeURIComponent(`/admin/leads/${id}?tab=${tab}`)}`} className="font-bold text-slate-900 hover:text-indigo-700">{r.name}</Link>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${PILL[r.status]}`}>{r.status === 'moved' ? (r.invited ? 'In Candidates · test sent' : 'In Candidates') : r.status === 'good_fit' ? 'Good fit · not in Candidates yet' : r.status_label}</span>
                        {(r.status === 'moved' || r.status === 'good_fit') && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">From lead screening · Good fit</span>}
                        <span className="text-xs text-slate-500">{[r.phone, r.subject, r.added_at && `Added ${formatDay(r.added_at)}`, costs?.per_person?.[r.id] && `${costs.per_person[r.id].calls} ${costs.per_person[r.id].calls === 1 ? 'call' : 'calls'} · ₹${costs.per_person[r.id].spent_inr.toLocaleString('en-IN')}`].filter(Boolean).join(' · ')}</span>
                        {r.status === 'moved' && <RegistrationBadges person={registrations?.people?.[r.id]} />}
                      </div>
                      {r.reason && <p className="text-sm text-slate-700 mt-0.5">{r.reason}</p>}
                      {r.evidence && <p className="text-xs text-slate-600 mt-0.5 border-l-2 border-amber-300 pl-2">From the call: {r.evidence}</p>}
                      {r.summary && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{r.summary}</p>}
                      {r.answers && r.answers.length > 0 && (
                        <details className="mt-1 text-xs text-slate-600">
                          <summary className="cursor-pointer font-semibold text-slate-500 hover:text-slate-800">Form answers ({r.answers.length})</summary>
                          <dl className="mt-1 grid sm:grid-cols-2 gap-x-4 gap-y-0.5">
                            {r.answers.map((a, i) => <div key={i} className="flex gap-1.5 min-w-0"><dt className="text-slate-500 truncate" title={a.q}>{a.q}:</dt><dd className="text-slate-900 font-medium truncate" title={a.a}>{a.a}</dd></div>)}
                          </dl>
                        </details>
                      )}
                    </div>
                    {r.status === 'needs_look' && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button type="button" onClick={() => void bulk('to_good_fit', {}, [r.id])} disabled={!!busy} className={buttonClass('primary', 'sm')}><Sparkles className="w-4 h-4" /> Move in</button>
                        <button type="button" onClick={() => void bulk('set_aside', {}, [r.id])} disabled={!!busy} className={buttonClass('secondary', 'sm')}><UserX className="w-4 h-4" /> Set aside</button>
                      </div>
                    )}
                  </li>
                ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {rows.length > 300 && <p className="px-4 py-3 text-xs text-slate-500 border-t border-slate-100">Showing 300 of {rows.length}. Download the list for everyone.</p>}
          </section>
        </>
      )}

      {waOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Send a WhatsApp message">
          <div className="mt-10 w-full max-w-2xl space-y-3 rounded-3xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">WhatsApp {pickedRows.length} {pickedRows.length === 1 ? 'person' : 'people'}</h2>
                <p className="text-sm text-slate-500">Each gets the message with their own name and details. Put a tag like {'{first_name}'} in a blank and it is filled per person.</p>
              </div>
              <button type="button" onClick={() => setWaOpen(false)} aria-label="Close" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><X className="h-4 w-4" /></button>
            </div>
            {waTemplates === null ? (
              <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading the approved templates…</p>
            ) : (
              <TemplateComposer
                templates={waTemplates}
                values={TAG_PLACEHOLDERS}
                needsConsent={false}
                loadError={waError}
                onSend={async (template) => {
                  const ok = await bulk('whatsapp', { template });
                  if (ok) setWaOpen(false);
                  return ok;
                }}
              />
            )}
            <p className="text-xs text-slate-500">People who replied STOP, or who never agreed to WhatsApp, are skipped and counted in the result.</p>
          </div>
        </div>
      )}

      {adding && (
        <LeadUploadDialog
          schoolId={schoolId}
          listId={id}
          onClose={() => setAdding(false)}
          onDone={(r) => { setAdding(false); setUpload({ added: r.added, skipped: r.skipped }); void load(); }}
        />
      )}
    </div>
  );
}
