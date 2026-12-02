'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlarmClock, ArrowRightLeft, CheckCircle2, CornerDownRight, Hand, Loader2, Lock, NotebookPen, Pin, Reply, ShieldCheck, ShieldAlert, UserCheck, UserRound, X } from 'lucide-react';
import type { CandidateNote, FollowUp, NoteKind, WorkspaceEvent } from '@/lib/types';
import { KIND_LABEL, KIND_TONE, NOTE_KINDS, bucketOf, describeEvent } from '@/lib/workspace';
import { Badge, Card, CardHeader, buttonClass, inputClass, selectClass } from './ui';
import { useAdmin } from './adminContext';

interface Staff { id: string; name: string; role: string }
interface View {
  notes: CandidateNote[];
  events: WorkspaceEvent[];
  follow_ups: FollowUp[];
  owner: { id: string; name: string; since: string } | null;
  handover: { id: string; kind: 'give' | 'ask'; from: { id: string; name: string }; to: { id: string; name: string }; requested_by: { id: string; name: string }; responder_id: string; note: string; requested_at: string; expires_at: string } | null;
  staff: Staff[];
  intact: boolean;
  me: { id: string; role: string; can_write: boolean; can_own: boolean; is_admin: boolean };
}

const ROLE: Record<string, string> = {
  SCHOOL_ADMIN: 'Admin', SUPER_ADMIN: 'Admin', HR: 'HR', REPORTING_MANAGER: 'Reviewer', INSTITUTE_HEAD: 'Principal', FINAL_DECISION_MAKER: 'Management',
};
const roleLabel = (r: string) => ROLE[r] ?? r;

const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** A value for a datetime-local box: `days` from today at `hour`:00 in the person's own clock. */
function localAt(days: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function inHours(h: number): string {
  const d = new Date(Date.now() + h * 3_600_000);
  d.setSeconds(0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const PRESETS: { label: string; value: () => string }[] = [
  { label: 'In 1 hour', value: () => inHours(1) },
  { label: 'Today 5 pm', value: () => localAt(0, 17) },
  { label: 'Tomorrow 10 am', value: () => localAt(1, 10) },
  { label: 'Tomorrow 5 pm', value: () => localAt(1, 17) },
  { label: 'In 3 days', value: () => localAt(3, 10) },
];

/**
 * The candidate's shared workspace: who is responsible, the follow-ups, and every note the team
 * has written. Notes cannot be edited or deleted; a mistake is put right with a new note.
 */
export default function CandidateWorkspace({ candidateId, candidateName }: { candidateId: string; candidateName: string }) {
  const { schoolId, toast } = useAdmin();
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');

  const [kind, setKind] = useState<NoteKind>('call');
  const [body, setBody] = useState('');
  const [remind, setRemind] = useState(false);
  const [remindAt, setRemindAt] = useState('');
  const [remindText, setRemindText] = useState('');
  const [remindOwner, setRemindOwner] = useState(false);

  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [correctBody, setCorrectBody] = useState('');

  const [panel, setPanel] = useState<'none' | 'handover' | 'ask' | 'assign' | 'decline' | 'followup'>('none');
  const [personId, setPersonId] = useState('');
  const [note, setNote] = useState('');
  const [fuText, setFuText] = useState('');
  const [fuAt, setFuAt] = useState('');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('');
  const [moving, setMoving] = useState<string | null>(null);
  const [moveAt, setMoveAt] = useState('');

  const url = `/api/candidates/${encodeURIComponent(candidateId)}/workspace?school_id=${encodeURIComponent(schoolId)}`;

  const load = useCallback(async () => {
    try {
      const r = await fetch(url);
      if (!r.ok) { setFailed(true); return; }
      setView(await r.json());
      setFailed(false);
    } catch { setFailed(true); }
  }, [url]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  // A link ending in #workspace should land here, but the workspace appears only after it loads.
  const loaded = !!view;
  useEffect(() => {
    if (!loaded || window.location.hash !== '#workspace') return;
    const t = window.setTimeout(() => document.getElementById('workspace')?.scrollIntoView({ block: 'start' }), 100);
    return () => window.clearTimeout(t);
  }, [loaded]);

  /** Sends one change; the server answers with the whole workspace, which replaces what is shown. */
  const send = async (payload: Record<string, unknown>, ok?: string): Promise<boolean> => {
    setBusy(String(payload.action));
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'That could not be saved. Try again.', 'error'); return false; }
      setView(d);
      if (ok) toast(ok, 'success');
      return true;
    } catch {
      toast('That could not be saved. Check your connection and try again.', 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  const noteById = useMemo(() => new Map((view?.notes ?? []).map((n) => [n.id, n])), [view]);
  const correctedBy = useMemo(() => {
    const m = new Map<string, CandidateNote[]>();
    for (const n of view?.notes ?? []) if (n.corrects) m.set(n.corrects, [...(m.get(n.corrects) ?? []), n]);
    return m;
  }, [view]);
  const replies = useMemo(() => {
    const m = new Map<string, CandidateNote[]>();
    for (const n of view?.notes ?? []) if (n.reply_to) m.set(n.reply_to, [...(m.get(n.reply_to) ?? []), n]);
    return m;
  }, [view]);

  if (failed && !view) return <Card><p className="text-sm text-slate-600">The workspace could not be loaded. <button type="button" onClick={() => void load()} className="font-semibold text-indigo-700 underline cursor-pointer">Try again</button></p></Card>;
  if (!view) return <Card><p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Opening the workspace…</p></Card>;

  const me = view.me;
  const mine = view.owner?.id === me.id;
  const h = view.handover;
  const iAnswer = !!h && h.responder_id === me.id;
  const iAsked = !!h && h.requested_by.id === me.id;
  const owners = view.staff.filter((s) => s.role === 'HR' || s.role === 'SCHOOL_ADMIN');
  const open = view.follow_ups.filter((f) => f.status === 'open');
  const now = new Date();
  const decisions = view.notes.filter((n) => n.kind === 'decision').slice(-3).reverse();
  const topLevel = view.notes.filter((n) => !n.reply_to);

  const timeline: ({ at: string } & ({ t: 'note'; n: CandidateNote } | { t: 'event'; e: WorkspaceEvent }))[] = [
    ...topLevel.map((n) => ({ at: n.created_at, t: 'note' as const, n })),
    ...view.events.map((e) => ({ at: e.created_at, t: 'event' as const, e })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const addNote = async () => {
    if (body.trim().length < 2) { toast('Write the note first.', 'error'); return; }
    const ok = await send({
      action: 'note', kind, body,
      ...(remind ? { remind_at: remindAt ? new Date(remindAt).toISOString() : '', remind_text: remindText, remind_owner: remindOwner } : {}),
    }, remind ? 'Note saved, and your reminder is set.' : 'Note saved.');
    if (ok) { setBody(''); setRemind(false); setRemindAt(''); setRemindText(''); setRemindOwner(false); }
  };

  const tag = (name: string) => setBody((b) => `${b}${b && !/\s$/.test(b) ? ' ' : ''}@${name} `);

  const choosePerson = () => { setPersonId(''); setNote(''); };

  return (
    <div id="workspace" className="scroll-mt-20"><Card padded={false} className="print:hidden overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-slate-100">
        <CardHeader
          title="Workspace"
          description={`Notes, decisions and follow-ups for ${candidateName}, shared by the whole team. Notes can't be changed once saved.`}
          action={
            view.intact
              ? <Badge tone="emerald"><ShieldCheck className="w-3.5 h-3.5" /> Record intact</Badge>
              : <Badge tone="rose"><ShieldAlert className="w-3.5 h-3.5" /> A note was changed outside the app</Badge>
          }
        />

        {/* Who is responsible */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${view.owner ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-200 text-slate-500'}`}><UserRound className="w-4 h-4" /></span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Responsible</p>
              <p className="text-sm font-bold text-slate-900 truncate">{view.owner ? (mine ? `You (${view.owner.name})` : view.owner.name) : 'Nobody yet'}</p>
              {view.owner && <p className="text-xs text-slate-500">Since {fmt(view.owner.since)}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!view.owner && me.can_own && !h && (
              <button type="button" disabled={!!busy} onClick={() => void send({ action: 'take' }, 'This candidate is now yours.')} className={buttonClass('primary', 'sm')}><Hand className="w-4 h-4" /> Take this candidate</button>
            )}
            {view.owner && mine && !h && (
              <>
                <button type="button" onClick={() => { choosePerson(); setPanel(panel === 'handover' ? 'none' : 'handover'); }} className={buttonClass('secondary', 'sm')}><ArrowRightLeft className="w-4 h-4" /> Hand over</button>
                <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Let go of this candidate? Anyone in HR can then take them.')) void send({ action: 'release' }, 'You let go of this candidate.'); }} className={buttonClass('ghost', 'sm')}>Let go</button>
              </>
            )}
            {view.owner && !mine && me.can_own && !h && (
              <button type="button" onClick={() => { setNote(''); setPanel(panel === 'ask' ? 'none' : 'ask'); }} className={buttonClass('secondary', 'sm')}><ArrowRightLeft className="w-4 h-4" /> Ask to take over</button>
            )}
            {me.is_admin && !h && (
              <button type="button" onClick={() => { choosePerson(); setPanel(panel === 'assign' ? 'none' : 'assign'); }} className={buttonClass('secondary', 'sm')}><UserCheck className="w-4 h-4" /> {view.owner ? 'Reassign' : 'Assign to…'}</button>
            )}
          </div>
        </div>

        {/* A request waiting for an answer */}
        {h && (
          <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-3" role="status">
            <p className="text-sm text-amber-950">
              {h.kind === 'give'
                ? <><strong>{h.from.name}</strong> wants to hand this candidate to <strong>{h.to.name}</strong>.</>
                : <><strong>{h.to.name}</strong> asks to take this candidate over from <strong>{h.from.name}</strong>.</>}
              {' '}Waiting for {h.responder_id === h.to.id ? h.to.name : h.from.name}. If nobody answers by {fmt(h.expires_at)}, nothing changes.
            </p>
            <p className="text-sm text-amber-950 bg-white/70 rounded-xl px-3 py-2 border border-amber-200 whitespace-pre-wrap">{h.note}</p>
            <div className="flex flex-wrap gap-2">
              {iAnswer && (
                <>
                  <button type="button" disabled={!!busy} onClick={() => void send({ action: 'respond', accept: true }, h.kind === 'give' ? 'You accepted. This candidate and their open follow-ups are now yours.' : 'You handed this candidate over.')} className={buttonClass('primary', 'sm')}><CheckCircle2 className="w-4 h-4" /> {h.kind === 'give' ? 'Accept' : 'Allow'}</button>
                  <button type="button" onClick={() => { setNote(''); setPanel(panel === 'decline' ? 'none' : 'decline'); }} className={buttonClass('secondary', 'sm')}>Decline</button>
                </>
              )}
              {(iAsked || me.is_admin) && <button type="button" disabled={!!busy} onClick={() => void send({ action: 'cancel' }, 'Request cancelled.')} className={buttonClass('ghost', 'sm')}>Cancel the request</button>}
            </div>
          </div>
        )}

        {/* Small forms for the ownership actions */}
        {(panel === 'handover' || panel === 'assign') && (
          <div className="mt-3 rounded-2xl border border-slate-200 p-4 space-y-3">
            <label className="block text-sm font-semibold text-slate-800" htmlFor="ws-person">{panel === 'assign' ? 'Give this candidate to' : 'Hand over to'}</label>
            <select id="ws-person" value={personId} onChange={(e) => setPersonId(e.target.value)} className={`${selectClass} w-full sm:w-72`}>
              <option value="">Choose a person…</option>
              {owners.filter((s) => s.id !== me.id && s.id !== view.owner?.id).map((s) => <option key={s.id} value={s.id}>{s.name} · {roleLabel(s.role)}</option>)}
            </select>
            {panel === 'handover' && (
              <>
                <label className="block text-sm font-semibold text-slate-800" htmlFor="ws-ho-note">Handover note</label>
                <textarea id="ws-ho-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is pending, what the candidate asked for, when to call." className={inputClass} />
                <p className="text-xs text-slate-500">They must accept. Until then it stays with you. Your open follow-ups move with the candidate.</p>
              </>
            )}
            {panel === 'assign' && <p className="text-xs text-slate-500">As admin, this takes effect straight away and the person is told.</p>}
            <div className="flex gap-2">
              <button type="button" disabled={!personId || !!busy || (panel === 'handover' && note.trim().length < 3)} className={buttonClass('primary', 'sm')}
                onClick={async () => { if (await send({ action: panel, user_id: personId, note }, panel === 'assign' ? 'Assigned.' : 'Sent. They will be asked to accept.')) setPanel('none'); }}>
                {busy === 'handover' || busy === 'assign' ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {panel === 'assign' ? 'Assign' : 'Send handover'}
              </button>
              <button type="button" onClick={() => setPanel('none')} className={buttonClass('ghost', 'sm')}>Cancel</button>
            </div>
          </div>
        )}
        {(panel === 'ask' || panel === 'decline') && (
          <div className="mt-3 rounded-2xl border border-slate-200 p-4 space-y-3">
            <label className="block text-sm font-semibold text-slate-800" htmlFor="ws-reason">{panel === 'ask' ? 'Why do you want to take this candidate over?' : 'Why are you declining?'}</label>
            <textarea id="ws-reason" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
            <div className="flex gap-2">
              <button type="button" disabled={note.trim().length < 3 || !!busy} className={buttonClass('primary', 'sm')}
                onClick={async () => {
                  const ok = panel === 'ask'
                    ? await send({ action: 'ask', note }, `Sent to ${view.owner?.name}.`)
                    : await send({ action: 'respond', accept: false, reason: note }, 'Declined. The candidate stays where they were.');
                  if (ok) setPanel('none');
                }}>{panel === 'ask' ? 'Send request' : 'Decline'}</button>
              <button type="button" onClick={() => setPanel('none')} className={buttonClass('ghost', 'sm')}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {/* Decisions stay at the top */}
      {decisions.length > 0 && (
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 bg-emerald-50/50 space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-800"><Pin className="w-3.5 h-3.5" /> Decisions</p>
          <ul className="space-y-2">
            {decisions.map((d) => (
              <li key={d.id} className="text-sm text-slate-900"><span className="font-semibold">{d.author.name}</span> <span className="text-slate-500">· {roleLabel(d.author.role)} · {fmt(d.created_at)}</span><p className="whitespace-pre-wrap">{d.body}</p></li>
            ))}
          </ul>
        </div>
      )}

      {/* Follow-ups */}
      <div className="px-5 sm:px-6 py-5 border-b border-slate-100 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2"><AlarmClock className="w-4 h-4 text-slate-500" /> Follow-ups {open.length > 0 && <span className="text-xs font-bold text-slate-500">({open.length} open)</span>}</h3>
          {me.can_write && <button type="button" onClick={() => { setFuText(''); setFuAt(''); setPanel(panel === 'followup' ? 'none' : 'followup'); }} className={buttonClass('secondary', 'sm')}>+ Add follow-up</button>}
        </div>
        {panel === 'followup' && (
          <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
            <input aria-label="What to follow up on" value={fuText} onChange={(e) => setFuText(e.target.value)} placeholder="For example: call back about the demo class" className={inputClass} />
            <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p.label} type="button" onClick={() => setFuAt(p.value())} className="px-2.5 py-1 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">{p.label}</button>)}</div>
            <input type="datetime-local" aria-label="Remind me at" value={fuAt} onChange={(e) => setFuAt(e.target.value)} className={`${inputClass} sm:w-64`} />
            <div className="flex gap-2">
              <button type="button" disabled={!fuAt || fuText.trim().length < 2 || !!busy} className={buttonClass('primary', 'sm')}
                onClick={async () => { if (await send({ action: 'follow_up', text: fuText, due_at: new Date(fuAt).toISOString() }, 'Follow-up set.')) setPanel('none'); }}>Set follow-up</button>
              <button type="button" onClick={() => setPanel('none')} className={buttonClass('ghost', 'sm')}>Cancel</button>
            </div>
          </div>
        )}
        {open.length === 0 && panel !== 'followup' && <p className="text-sm text-slate-500">Nothing to follow up. When the candidate says &ldquo;call me at 5&rdquo;, set it with the note and it reaches the right person at that time.</p>}
        <ul className="space-y-2">
          {open.map((f) => {
            const late = bucketOf(f.due_at, now) === 'overdue';
            const can = f.owner.id === me.id || me.is_admin;
            return (
              <li key={f.id} className={`rounded-2xl border p-3 ${late ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-white'}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{f.text}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      <span className={late ? 'font-bold text-rose-700' : 'font-semibold'}>{late ? 'Overdue · ' : ''}{fmt(f.due_at)}</span>
                      {' · for '}{f.owner.id === me.id ? 'you' : f.owner.name}{f.set_by.id !== f.owner.id ? ` · set by ${f.set_by.name}` : ''}
                    </p>
                  </div>
                  {(can || f.set_by.id === me.id) && (
                    <div className="flex flex-wrap gap-1.5">
                      {can && <button type="button" onClick={() => { setFinishing(finishing === f.id ? null : f.id); setOutcome(''); setMoving(null); }} className={buttonClass('primary', 'sm')}>Done</button>}
                      <button type="button" onClick={() => { setMoving(moving === f.id ? null : f.id); setMoveAt(''); setFinishing(null); }} className={buttonClass('secondary', 'sm')}>Change time</button>
                      <button type="button" disabled={!!busy} onClick={() => { if (window.confirm('Cancel this follow-up?')) void send({ action: 'follow_up_cancel', follow_up_id: f.id }, 'Cancelled.'); }} className={buttonClass('ghost', 'sm')}>Cancel</button>
                    </div>
                  )}
                </div>
                {finishing === f.id && (
                  <div className="mt-3 space-y-2">
                    <label className="block text-xs font-semibold text-slate-700" htmlFor={`out-${f.id}`}>What happened? This is saved as a note.</label>
                    <textarea id={`out-${f.id}`} rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} className={inputClass} />
                    <button type="button" disabled={outcome.trim().length < 2 || !!busy} className={buttonClass('primary', 'sm')}
                      onClick={async () => { if (await send({ action: 'follow_up_done', follow_up_id: f.id, outcome }, 'Marked done and noted.')) setFinishing(null); }}>Save and mark done</button>
                  </div>
                )}
                {moving === f.id && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p.label} type="button" onClick={() => setMoveAt(p.value())} className="px-2.5 py-1 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">{p.label}</button>)}</div>
                    <div className="flex flex-wrap gap-2">
                      <input type="datetime-local" aria-label="New time" value={moveAt} onChange={(e) => setMoveAt(e.target.value)} className={`${inputClass} sm:w-64`} />
                      <button type="button" disabled={!moveAt || !!busy} className={buttonClass('primary', 'sm')}
                        onClick={async () => { if (await send({ action: 'follow_up_move', follow_up_id: f.id, due_at: new Date(moveAt).toISOString() }, 'Time changed.')) setMoving(null); }}>Save time</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Write a note */}
      {me.can_write && (
        <div className="px-5 sm:px-6 py-5 border-b border-slate-100 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2"><NotebookPen className="w-4 h-4 text-slate-500" /> Add a note</h3>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind of note">
            {NOTE_KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} title={k.hint} onClick={() => { setKind(k.id); if (k.id === 'callback') setRemind(true); }}
                className={`px-3 py-1.5 rounded-full border text-xs font-semibold cursor-pointer ${kind === k.id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{k.label}</button>
            ))}
          </div>
          <textarea aria-label="Note" rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)}
            placeholder={NOTE_KINDS.find((k) => k.id === kind)?.hint + '. For example: free after 5 pm on weekdays, prefers Vikarabad.'} className={inputClass} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Tag a colleague:</span>
            {view.staff.filter((s) => s.id !== me.id).slice(0, 8).map((s) => <button key={s.id} type="button" onClick={() => tag(s.name)} className="px-2 py-0.5 rounded-full bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer">@{s.name}</button>)}
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer w-fit">
            <input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} className="w-4 h-4 accent-indigo-600" /> Remind me about this
          </label>
          {remind && (
            <div className="rounded-2xl border border-slate-200 p-3 space-y-2">
              <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p.label} type="button" onClick={() => setRemindAt(p.value())} className="px-2.5 py-1 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">{p.label}</button>)}</div>
              <input type="datetime-local" aria-label="Remind me at" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} className={`${inputClass} sm:w-64`} />
              <input aria-label="Reminder text (optional)" value={remindText} onChange={(e) => setRemindText(e.target.value)} placeholder="Reminder text (optional, the note is used otherwise)" className={inputClass} />
              {view.owner && !mine && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer w-fit"><input type="checkbox" checked={remindOwner} onChange={(e) => setRemindOwner(e.target.checked)} className="w-4 h-4 accent-indigo-600" /> Remind {view.owner.name} (who is responsible) instead of me</label>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Once saved, a note can&apos;t be edited or deleted. It shows your name and the time.</p>
            <button type="button" disabled={!!busy || body.trim().length < 2 || (remind && !remindAt)} onClick={() => void addNote()} className={buttonClass('primary')}>
              {busy === 'note' ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save note
            </button>
          </div>
        </div>
      )}

      {/* Timeline */}
      <div className="px-5 sm:px-6 py-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Timeline</h3>
        {timeline.length === 0 ? (
          <p className="text-sm text-slate-500">No notes yet. The first note starts the record.</p>
        ) : (
          <ol className="space-y-3">
            {timeline.map((item) => {
              if (item.t === 'event') {
                return <li key={item.e.id} className="flex items-start gap-2 text-xs text-slate-500 pl-1"><ArrowRightLeft className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span>{describeEvent(item.e)}{item.e.text ? <> <em className="not-italic text-slate-700">&ldquo;{item.e.text}&rdquo;</em></> : null} <span className="text-slate-400">· {fmt(item.e.created_at)}</span></span></li>;
              }
              const n = item.n;
              const fixes = correctedBy.get(n.id) ?? [];
              const target = n.corrects ? noteById.get(n.corrects) : undefined;
              const kids = replies.get(n.id) ?? [];
              return (
                <li key={n.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-bold text-slate-900">{n.author.name}</span>
                    <Badge tone="slate">{roleLabel(n.author.role)}</Badge>
                    <Badge tone={KIND_TONE[n.kind]}>{KIND_LABEL[n.kind]}</Badge>
                    <span className="text-xs text-slate-500">{fmt(n.created_at)} · note {n.seq}</span>
                  </div>
                  {target && <p className="text-xs font-semibold text-amber-800 mt-1">Correction to note {target.seq} ({target.author.name}, {fmt(target.created_at)}). The original stays as written.</p>}
                  <p className="text-sm text-slate-900 mt-2 whitespace-pre-wrap break-words">{n.body}</p>
                  {fixes.length > 0 && <p className="text-xs font-semibold text-amber-800 mt-2">Corrected in note {fixes.map((x) => x.seq).join(', ')}.</p>}
                  {n.follow_up_id && <p className="text-xs text-slate-500 mt-2">Follow-up closed with this note.</p>}
                  {kids.length > 0 && (
                    <ul className="mt-3 space-y-2 border-l-2 border-slate-100 pl-3">
                      {kids.map((k) => (
                        <li key={k.id} className="text-sm"><span className="font-semibold text-slate-900">{k.author.name}</span> <span className="text-xs text-slate-500">· {roleLabel(k.author.role)} · {fmt(k.created_at)} · note {k.seq}</span><p className="whitespace-pre-wrap break-words text-slate-800">{k.body}</p></li>
                      ))}
                    </ul>
                  )}
                  {me.can_write && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {n.kind !== 'correction' && <button type="button" onClick={() => { setReplyTo(replyTo === n.id ? null : n.id); setReplyBody(''); setCorrecting(null); }} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer"><Reply className="w-3.5 h-3.5" /> Reply</button>}
                      {n.kind !== 'correction' && <button type="button" onClick={() => { setCorrecting(correcting === n.id ? null : n.id); setCorrectBody(''); setReplyTo(null); }} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-amber-700 cursor-pointer"><CornerDownRight className="w-3.5 h-3.5" /> Correct this note</button>}
                    </div>
                  )}
                  {replyTo === n.id && (
                    <div className="mt-2 space-y-2">
                      <textarea aria-label="Your reply" rows={2} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} className={inputClass} />
                      <div className="flex gap-2">
                        <button type="button" disabled={replyBody.trim().length < 2 || !!busy} className={buttonClass('primary', 'sm')} onClick={async () => { if (await send({ action: 'note', kind: 'discussion', body: replyBody, reply_to: n.id }, 'Reply saved.')) setReplyTo(null); }}>Send reply</button>
                        <button type="button" onClick={() => setReplyTo(null)} className={buttonClass('ghost', 'sm')}>Cancel</button>
                      </div>
                    </div>
                  )}
                  {correcting === n.id && (
                    <div className="mt-2 space-y-2">
                      <label className="block text-xs font-semibold text-slate-700" htmlFor={`fix-${n.id}`}>Write the right information. The original note stays, with yours beside it.</label>
                      <textarea id={`fix-${n.id}`} rows={2} value={correctBody} onChange={(e) => setCorrectBody(e.target.value)} className={inputClass} />
                      <div className="flex gap-2">
                        <button type="button" disabled={correctBody.trim().length < 2 || !!busy} className={buttonClass('primary', 'sm')} onClick={async () => { if (await send({ action: 'correct', note_id: n.id, body: correctBody }, 'Correction saved.')) setCorrecting(null); }}>Save correction</button>
                        <button type="button" onClick={() => setCorrecting(null)} className={buttonClass('ghost', 'sm')}><X className="w-3.5 h-3.5" /> Cancel</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card></div>
  );
}
