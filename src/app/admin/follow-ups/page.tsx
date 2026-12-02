'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlarmClock, ArrowRightLeft, CheckCircle2, Loader2, Phone, UsersRound } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, Card, CardHeader, EmptyState, PageHeader, buttonClass, inputClass } from '@/components/admin/ui';
import type { FollowUp } from '@/lib/types';

type Row = FollowUp & { candidate_name: string; candidate_phone: string; bucket?: 'overdue' | 'today' | 'upcoming' };
interface Data {
  my_follow_ups: Row[];
  my_candidates: { id: string; name: string; phone: string; subject: string; since: string; next_due: string | null }[];
  handovers: { candidate_id: string; candidate_name: string; kind: 'give' | 'ask'; from: { name: string }; to: { name: string }; requested_by: { name: string }; note: string; expires_at: string }[];
  unassigned: number;
  team?: { id: string; name: string; candidates: number; open: number; overdue: number }[];
}

const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** One person's day: what is late, what is due today, who they are responsible for, and what is waiting for their answer. */
export default function FollowUpsPage() {
  const { schoolId, toast } = useAdmin();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/workspace?school_id=${encodeURIComponent(schoolId)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load.');
      setData(d);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [schoolId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    const every = window.setInterval(() => void load(), 60_000);
    return () => { window.clearTimeout(t); window.clearInterval(every); };
  }, [load]);

  const finish = async (f: Row) => {
    setBusy(f.id);
    try {
      const r = await fetch(`/api/candidates/${encodeURIComponent(f.candidate_id)}/workspace?school_id=${encodeURIComponent(schoolId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'follow_up_done', follow_up_id: f.id, outcome }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'That could not be saved.', 'error'); return; }
      toast('Marked done and noted on the candidate.', 'success');
      setFinishing(null); setOutcome('');
      await load();
    } finally { setBusy(''); }
  };

  if (error && !data) return <Card><p className="text-sm text-rose-700">{error}</p></Card>;
  if (!data) return <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading your follow-ups…</p>;

  const open = data.my_follow_ups.filter((f) => f.status === 'open');
  const groups: { key: 'overdue' | 'today' | 'upcoming'; title: string; tone: 'rose' | 'amber' | 'slate' }[] = [
    { key: 'overdue', title: 'Overdue', tone: 'rose' },
    { key: 'today', title: 'Today', tone: 'amber' },
    { key: 'upcoming', title: 'Coming up', tone: 'slate' },
  ];
  const done = data.my_follow_ups.filter((f) => f.status === 'done');

  return (
    <div className="space-y-6">
      <PageHeader
        title="My follow-ups"
        description="Everything you promised a candidate, in time order, and the candidates you are responsible for."
        badge={data.unassigned > 0 ? <Badge tone="amber">{data.unassigned} candidate{data.unassigned === 1 ? '' : 's'} nobody is responsible for</Badge> : undefined}
        actions={data.unassigned > 0 ? <Link href="/admin/candidates" className={buttonClass('secondary', 'sm')}>Open Candidates</Link> : undefined}
      />

      {data.handovers.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/60">
          <CardHeader title="Waiting for your answer" description="Open the candidate to accept or decline. If nobody answers in time, nothing changes." />
          <ul className="space-y-2">
            {data.handovers.map((h) => (
              <li key={h.candidate_id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-amber-200 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-amber-700" /> {h.candidate_name}</p>
                  <p className="text-xs text-slate-600">{h.kind === 'give' ? `${h.from.name} wants to hand this candidate to you` : `${h.requested_by.name} asks to take this candidate over`} · answer by {fmt(h.expires_at)}</p>
                  <p className="text-xs text-slate-700 mt-1 line-clamp-2">&ldquo;{h.note}&rdquo;</p>
                </div>
                <Link href={`/admin/candidates/${h.candidate_id}?from=${encodeURIComponent('/admin/follow-ups')}#workspace`} className={buttonClass('primary', 'sm')}>Open and answer</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {open.length === 0 ? (
        <Card><EmptyState Icon={AlarmClock} title="Nothing to follow up" description="When a candidate asks to be called at a time, add a note on their page with &ldquo;Remind me&rdquo; and it will show up here." /></Card>
      ) : (
        groups.map((g) => {
          const rows = open.filter((f) => f.bucket === g.key);
          if (rows.length === 0) return null;
          return (
            <Card key={g.key} padded={false}>
              <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2"><Badge tone={g.tone}>{g.title}</Badge><span className="text-xs text-slate-500">{rows.length}</span></div>
              <ul className="divide-y divide-slate-100">
                {rows.map((f) => (
                  <li key={f.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/admin/candidates/${f.candidate_id}?from=${encodeURIComponent('/admin/follow-ups')}#workspace`} className="text-sm font-bold text-slate-900 hover:text-indigo-700">{f.candidate_name}</Link>
                        <p className="text-sm text-slate-700">{f.text}</p>
                        <p className={`text-xs mt-0.5 ${g.key === 'overdue' ? 'font-bold text-rose-700' : 'text-slate-500'}`}>{fmt(f.due_at)}{f.set_by.id !== f.owner.id ? ` · set by ${f.set_by.name}` : ''}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {f.candidate_phone && <a href={`tel:${f.candidate_phone}`} className={buttonClass('secondary', 'sm')}><Phone className="w-4 h-4" /> Call</a>}
                        <button type="button" onClick={() => { setFinishing(finishing === f.id ? null : f.id); setOutcome(''); }} className={buttonClass('primary', 'sm')}><CheckCircle2 className="w-4 h-4" /> Done</button>
                      </div>
                    </div>
                    {finishing === f.id && (
                      <div className="mt-3 space-y-2">
                        <label className="block text-xs font-semibold text-slate-700" htmlFor={`o-${f.id}`}>What happened? This is saved as a note on {f.candidate_name}.</label>
                        <textarea id={`o-${f.id}`} rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} className={inputClass} />
                        <button type="button" disabled={outcome.trim().length < 2 || busy === f.id} onClick={() => void finish(f)} className={buttonClass('primary', 'sm')}>
                          {busy === f.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save and mark done
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      )}

      <Card>
        <CardHeader title="Candidates I am responsible for" description={data.my_candidates.length ? undefined : 'None yet. Open a candidate and choose Take this candidate.'} />
        {data.my_candidates.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {data.my_candidates.map((c) => (
              <li key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/admin/candidates/${c.id}?from=${encodeURIComponent('/admin/follow-ups')}#workspace`} className="text-sm font-bold text-slate-900 hover:text-indigo-700">{c.name}</Link>
                  <p className="text-xs text-slate-500">{[c.subject, c.phone].filter(Boolean).join(' · ')}</p>
                </div>
                <span className="text-xs text-slate-600">{c.next_due ? `Next: ${fmt(c.next_due)}` : 'No follow-up set'}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {done.length > 0 && (
        <Card>
          <CardHeader title="Recently done" />
          <ul className="divide-y divide-slate-100 text-sm">
            {done.map((f) => <li key={f.id} className="py-2 flex flex-wrap justify-between gap-2"><span><span className="font-semibold text-slate-800">{f.candidate_name}</span> <span className="text-slate-600">· {f.text}</span></span><span className="text-xs text-slate-500">{f.done_at ? fmt(f.done_at) : ''}</span></li>)}
          </ul>
        </Card>
      )}

      {data.team && data.team.length > 0 && (
        <Card padded={false}>
          <div className="p-5 pb-3"><CardHeader title="The team" description="Who is responsible for how many candidates, and whose follow-ups are late." /></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500 border-y border-slate-100"><th className="px-5 py-2">Person</th><th className="px-3 py-2">Candidates</th><th className="px-3 py-2">Open follow-ups</th><th className="px-5 py-2">Overdue</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {data.team.map((t) => (
                  <tr key={t.id}><td className="px-5 py-2.5 font-semibold text-slate-900 flex items-center gap-2"><UsersRound className="w-4 h-4 text-slate-400" /> {t.name}</td><td className="px-3 py-2.5">{t.candidates}</td><td className="px-3 py-2.5">{t.open}</td><td className="px-5 py-2.5">{t.overdue > 0 ? <Badge tone="rose">{t.overdue} overdue</Badge> : <span className="text-slate-400">0</span>}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
