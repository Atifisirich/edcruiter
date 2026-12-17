'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { Card, CardHeader, SaveBar, buttonClass } from './ui';

type Staff = { id: string; name: string; role: string; open: number };
type View = { enabled: boolean; user_ids: string[]; paused_ids: string[]; staff: Staff[]; unassigned: number };

function schoolQuery() {
  try {
    const id = localStorage.getItem('edcruiter_school_id');
    return id ? `?school_id=${encodeURIComponent(id)}` : '';
  } catch {
    return '';
  }
}

const URL_BASE = '/api/school/auto-assign';

export default function AutoAssignCard() {
  const [data, setData] = useState<View | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [paused, setPaused] = useState<string[]>([]);
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const apply = (d: View) => {
    setData(d); setEnabled(d.enabled); setIds(d.user_ids); setPaused(d.paused_ids);
    setSaved(JSON.stringify([d.enabled, d.user_ids, d.paused_ids]));
  };

  useEffect(() => {
    let off = false;
    fetch(`${URL_BASE}${schoolQuery()}`)
      .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }))
      .then(({ ok, status, body }) => { if (!off) { if (status === 401 || status === 403) setHidden(true); else if (ok) apply(body); else setError(body.error || 'Could not load the setting.'); } })
      .catch(() => { if (!off) setError('Could not load the setting.'); });
    return () => { off = true; };
  }, []);

  const dirty = data ? JSON.stringify([enabled, ids, paused]) !== saved : false;
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const save = async () => {
    setSaving(true); setError(null); setNotice(null);
    try {
      const res = await fetch(`${URL_BASE}${schoolQuery()}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, user_ids: ids, paused_ids: paused }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save.');
      apply(body);
      setNotice('Saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally { setSaving(false); }
  };

  const runNow = async () => {
    setRunning(true); setError(null); setNotice(null);
    try {
      const res = await fetch(`${URL_BASE}${schoolQuery()}`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not assign.');
      apply(body);
      setNotice(`Assigned ${body.assigned} candidate${body.assigned === 1 ? '' : 's'}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not assign.');
    } finally { setRunning(false); }
  };

  if (hidden) return null;
  return (
    <Card>
      <CardHeader title="Automatic assignment" description="New candidates are given to your recruiters one by one, an equal share each. You can still reassign by hand, and each recruiter is told." />
      {!data ? (
        error ? <p className="text-sm text-rose-700">{error}</p> : <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
      ) : (
        <div className="space-y-4">
          <label className="flex items-center gap-3 text-sm font-semibold text-slate-900 cursor-pointer">
            <input type="checkbox" role="switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-5 h-5 accent-indigo-600" />
            Assign new candidates automatically
          </label>
          <div>
            <p className="text-xs font-bold text-slate-700 mb-2">Who is in the rotation</p>
            {data.staff.length === 0 ? (
              <p className="text-sm text-slate-500">Add a recruiter (HR) to your team first.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {data.staff.map((s) => {
                  const inRotation = ids.includes(s.id);
                  return (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
                      <label className="flex items-center gap-2 text-sm text-slate-900 flex-1 min-w-40 cursor-pointer">
                        <input type="checkbox" checked={inRotation} onChange={() => toggle(ids, setIds, s.id)} className="w-4 h-4 accent-indigo-600" />
                        <span className="font-medium">{s.name}</span>
                        <span className="text-xs text-slate-500">{s.role === 'HR' ? 'Recruiter' : 'Admin'}</span>
                      </label>
                      <span className="text-xs text-slate-500">{s.open} open</span>
                      <label className={`flex items-center gap-1.5 text-xs ${inRotation ? 'text-slate-700 cursor-pointer' : 'text-slate-300'}`}>
                        <input type="checkbox" disabled={!inRotation} checked={paused.includes(s.id)} onChange={() => toggle(paused, setPaused, s.id)} className="w-4 h-4 accent-amber-600" />
                        Paused (on leave)
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="text-[11px] text-slate-500 mt-2">A paused person gets no new candidates until you untick this. If shares are uneven because of reassigning by hand, the next candidate goes to whoever has the fewest open.</p>
          </div>

          {error && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-start gap-2"><AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span></div>}
          {notice && <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /><span>{notice}</span></div>}

          <SaveBar onSave={save} saving={saving} dirty={dirty}>
            <button type="button" onClick={runNow} disabled={running || dirty || !data.enabled || data.unassigned === 0} className={buttonClass('secondary')}>
              {running ? 'Assigning…' : 'Assign the unassigned candidates now'}
            </button>
            <span className="text-xs text-slate-500">{data.unassigned} without a recruiter{dirty ? ' (save first)' : ''}</span>
          </SaveBar>
        </div>
      )}
    </Card>
  );
}
