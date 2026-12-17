'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAdmin } from './adminContext';
import { Card, CardHeader, buttonClass, inputClass, selectClass } from './ui';
import { isHiringTeam } from '@/lib/permissions';
import { CONSENT_MODES, MODE_LABELS, type BackgroundCheckMode } from '@/lib/backgroundCheck';

interface Item { key: string; label: string; done: boolean; note?: string; by?: { id: string; name: string }; at?: string }
interface State { mode: BackgroundCheckMode; items: Item[]; consent_at: string | null; consent_mode: string | null; completed_at: string | null }

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** The background verification checklist on a teacher's page. HR and admin tick; everyone else reads. */
export default function BackgroundCheckPanel({ candidateId }: { candidateId: string }) {
  const { user, schoolId, toast } = useAdmin();
  const editable = isHiringTeam(user?.role);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [consentDate, setConsentDate] = useState('');
  const [consentHow, setConsentHow] = useState<string>(CONSENT_MODES[0]);
  const url = `/api/candidates/${encodeURIComponent(candidateId)}/background-check?school_id=${encodeURIComponent(schoolId)}`;

  const load = useCallback(async () => {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) setState(await r.json());
  }, [url]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast(d.error || 'That could not be saved.', 'error'); return; }
      setState(d);
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  // Hidden when the school does not use the step and nothing was ever recorded.
  if (state.mode === 'off' && !state.items.some((i) => i.done) && !state.consent_at) return null;

  const required = state.items.filter((i) => !i.label.includes('optional'));
  const doneCount = required.filter((i) => i.done).length;

  return (
    <Card className="mt-6 print:hidden">
      <CardHeader
        title="Background verification"
        description={`${MODE_LABELS[state.mode]}. ${doneCount} of ${required.length} required checks done${state.consent_at ? '' : ', consent not recorded'}.${state.completed_at ? ` Completed on ${fmt(state.completed_at)}.` : ''}`}
      />
      <ul className="divide-y divide-slate-100">
        {state.items.map((i) => (
          <li key={i.key} className="py-3">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={i.done}
                disabled={!editable || busy}
                onChange={(e) => void post({ key: i.key, done: e.target.checked, note: notes[i.key] ?? i.note ?? '' })}
                className="mt-1 w-4 h-4 accent-indigo-600"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{i.label}</span>
                {i.done && i.by && i.at && <span className="block text-xs text-slate-500">Ticked by {i.by.name} on {fmt(i.at)}</span>}
                {i.note && <span className="block text-sm text-slate-600 break-words">{i.note}</span>}
              </span>
            </label>
            {editable && (
              <div className="mt-2 ml-7 flex gap-2">
                <input
                  className={inputClass}
                  placeholder="Note (what you saw or who you spoke to)"
                  maxLength={300}
                  value={notes[i.key] ?? i.note ?? ''}
                  onChange={(e) => setNotes((p) => ({ ...p, [i.key]: e.target.value }))}
                />
                <button type="button" disabled={busy} onClick={() => void post({ key: i.key, done: i.done, note: notes[i.key] ?? i.note ?? '' })} className={buttonClass('secondary', 'sm')}>Save note</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 rounded-xl bg-slate-50 p-4">
        <p className="text-sm font-semibold text-slate-900">Teacher&rsquo;s consent</p>
        {state.consent_at ? (
          <p className="text-sm text-slate-600 mt-1">
            Consent taken on {fmt(state.consent_at)}{state.consent_mode ? ` (${state.consent_mode})` : ''}.
            {editable && <button type="button" disabled={busy} onClick={() => void post({ consent_at: '' })} className="ml-2 text-indigo-600 font-semibold hover:underline cursor-pointer">Clear</button>}
          </p>
        ) : editable ? (
          <div className="mt-2 flex flex-wrap gap-2 items-center">
            <input type="date" className={inputClass} style={{ maxWidth: 180 }} value={consentDate} onChange={(e) => setConsentDate(e.target.value)} />
            <select className={selectClass} style={{ maxWidth: 160 }} value={consentHow} onChange={(e) => setConsentHow(e.target.value)}>
              {CONSENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <button type="button" disabled={busy || !consentDate} onClick={() => void post({ consent_at: consentDate, consent_mode: consentHow })} className={buttonClass('primary', 'sm')}>Record consent</button>
          </div>
        ) : (
          <p className="text-sm text-slate-500 mt-1">Not recorded yet.</p>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-400">This is a record for your school&rsquo;s files. Confirm the consent wording and what you may check with your lawyer.</p>
    </Card>
  );
}
