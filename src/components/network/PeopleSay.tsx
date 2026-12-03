'use client';

/**
 * On a teacher's page: skills with endorsements, recommendations the teacher
 * accepted, and for signed-in teachers the buttons to endorse, recommend or report.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Flag, Loader2, Plus, Quote, Sparkles } from 'lucide-react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { netApi } from './api';

interface Author { name: string; handle: string | null; photo: string; headline: string }
interface Data {
  endorsements: Record<string, { count: number; mine: boolean }>;
  recommendations: { id: string; relationship: string; text: string; created_at: string; author: Author }[];
  i_recommended: boolean;
  signed_in: boolean;
  own: boolean;
  skills: string[];
}

export default function PeopleSay({ handle, name }: { handle: string; name: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [writing, setWriting] = useState(false);
  const [relationship, setRelationship] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const load = useCallback(() => netApi<Data>(`/api/network/people?handle=${encodeURIComponent(handle)}`).then(setData).catch(() => setData(null)), [handle]);
  useEffect(() => { void load(); }, [load]);

  if (!data) return null;
  const canAct = data.signed_in && !data.own;

  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError('');
    setOk('');
    try {
      await netApi('/api/network/people', 'POST', body);
      setOk(done);
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const first = name.split(/\s+/)[0];

  return (
    <>
      {data.skills.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 mb-4"><Sparkles className="w-5 h-5 text-indigo-600" />Skills</h2>
          <ul className="flex flex-wrap gap-2">
            {data.skills.map((s) => {
              const e = data.endorsements[s];
              return (
                <li key={s} className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-slate-100 text-slate-700 text-sm">
                  {s}
                  {e && e.count > 0 && <span className="text-xs font-semibold text-indigo-700" title={`${e.count} teacher${e.count === 1 ? '' : 's'} vouch for this`}>{e.count}</span>}
                  {canAct && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={!!e?.mine}
                      aria-label={e?.mine ? `Take back your endorsement for ${s}` : `Endorse ${first} for ${s}`}
                      onClick={() => post({ action: 'endorse', handle, skill: s, on: !e?.mine }, e?.mine ? 'Endorsement taken back.' : `You endorsed ${first} for ${s}.`)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${e?.mine ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-300 text-slate-600 hover:border-indigo-400'}`}
                    >
                      {e?.mine ? '✓' : <Plus className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {canAct && <p className="mt-3 text-xs text-slate-500">Press + on a skill you have seen {first} use.</p>}
        </section>
      )}

      {(data.recommendations.length > 0 || canAct) && (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Quote className="w-5 h-5 text-indigo-600" />Recommendations</h2>
            {canAct && !data.i_recommended && !writing && (
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setWriting(true)}>Recommend {first}</button>
            )}
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
          {ok && <OkNote>{ok}</OkNote>}
          {writing && (
            <form
              className="space-y-3 border border-slate-200 rounded-xl p-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await post({ action: 'recommend', handle, relationship, text }, `Sent. It shows here once ${first} accepts it.`)) { setWriting(false); setText(''); setRelationship(''); }
              }}
            >
              <label className="block">
                <span className={labelClass}>How do you know {first}?</span>
                <input className={`${inputClass} mt-1`} maxLength={100} value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder="Worked together at DPS Pune, 2021 to 2024" />
              </label>
              <label className="block">
                <span className={labelClass}>Your recommendation</span>
                <textarea className={`${inputClass} mt-1 min-h-28`} maxLength={1200} value={text} onChange={(e) => setText(e.target.value)} placeholder={`What is ${first} like as a teacher? What did you see them do well?`} />
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setWriting(false)}>Cancel</button>
                <button type="submit" className={buttonClass('primary', 'sm')} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Send</button>
              </div>
            </form>
          )}
          {data.recommendations.length === 0 && !writing && <p className="text-sm text-slate-500">No recommendations yet.</p>}
          <ul className="space-y-4">
            {data.recommendations.map((r) => (
              <li key={r.id} className="border-l-2 border-indigo-200 pl-4 space-y-1">
                <p className="text-slate-700 whitespace-pre-line">{r.text}</p>
                <p className="text-sm text-slate-500">
                  {r.author.handle ? <Link href={`/t/${r.author.handle}`} className="font-semibold text-slate-800 hover:text-indigo-700">{r.author.name}</Link> : <span className="font-semibold text-slate-800">{r.author.name}</span>}
                  {' · '}{r.relationship}
                  {data.signed_in && !data.own && (
                    <button type="button" className="ml-2 text-xs text-slate-400 hover:text-rose-700" onClick={() => { const reason = window.prompt('What is wrong with it?'); if (reason) void post({ action: 'report', target: 'recommendation', id: r.id, reason }, 'Reported. Edcruiter will look at it.'); }}>Report</button>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!data.own && (
        <p className="text-center">
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-700"
            onClick={() => { const reason = window.prompt('What is wrong with this page?'); if (reason) void post({ action: 'report', target: 'page', id: handle, reason }, 'Reported. Edcruiter will look at it.'); }}
          >
            <Flag className="w-3.5 h-3.5" /> Report this page
          </button>
        </p>
      )}
    </>
  );
}
