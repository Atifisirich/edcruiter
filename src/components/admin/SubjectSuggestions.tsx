'use client';

/**
 * Teachers with no subject: suggestions HR reviews before anything changes, and a way
 * to ask the rest to choose their own. Nothing is saved until HR clicks Apply.
 */

import React, { useState } from 'react';
import { MessageCircle, Sparkles } from 'lucide-react';
import { buttonClass } from './ui';
import { SOURCE_LABEL, type SubjectSuggestion } from '@/lib/subjectSuggest';

interface Report { suggestions: SubjectSuggestion[]; without_suggestion: number; unresolved_total: number }

const CONF_STYLE = { high: 'bg-emerald-50 text-emerald-800 border-emerald-200', medium: 'bg-amber-50 text-amber-900 border-amber-200', low: 'bg-slate-100 text-slate-700 border-slate-200' } as const;

export default function SubjectSuggestions({ schoolId, onChanged }: { schoolId: string; onChanged?: () => void }) {
  const [report, setReport] = useState<Report | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const url = `/api/subjects/suggest?school_id=${encodeURIComponent(schoolId)}`;

  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true); setMessage(null);
    try { return await fn(); } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : 'Something went wrong.' }); } finally { setBusy(false); }
  };

  const find = () => run(async () => {
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not find suggestions.');
    setReport(data);
    // High-confidence ones start ticked; the rest are HR's call.
    setPicked(new Set((data.suggestions as SubjectSuggestion[]).filter((s) => s.confidence === 'high').map((s) => s.candidate_id)));
    if (!data.unresolved_total) setMessage({ ok: true, text: 'Everyone has a subject.' });
  });

  const apply = (ids: string[]) => run(async () => {
    const items = (report?.suggestions ?? []).filter((s) => ids.includes(s.candidate_id)).map((s) => ({ id: s.candidate_id, subject: s.subject }));
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not apply.');
    setMessage({ ok: true, text: `${data.applied} subject${data.applied === 1 ? '' : 's'} set${data.skipped ? `, ${data.skipped} skipped (${data.first_problem})` : ''}.` });
    onChanged?.();
    await find();
  });

  const ask = () => run(async () => {
    if (!window.confirm('Send everyone with no subject a message asking them to choose it? Anyone asked in the last day is skipped.')) return;
    const res = await fetch(`/api/subjects/ask?school_id=${encodeURIComponent(schoolId)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not send.');
    setMessage({ ok: true, text: `Asked ${data.asked} teachers (${data.whatsapp} by WhatsApp, ${data.email} by email). ${data.asked_recently} asked recently, ${data.could_not_reach} could not be reached.` });
    onChanged?.();
  });

  const rows = report?.suggestions ?? [];
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });

  return (
    <section className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3">
      <div>
        <h2 className="text-sm font-black text-slate-900">Teachers with no subject</h2>
        <p className="text-xs text-slate-500">Find a likely subject from the vacancy they applied to, their CV, qualification and screening call. Nothing changes until you apply. Or ask the teachers to choose it themselves.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void find()} disabled={busy} className={buttonClass('primary', 'sm')}><Sparkles className="h-4 w-4" /> Suggest subjects</button>
        <button type="button" onClick={() => void ask()} disabled={busy} className={buttonClass('secondary', 'sm')}><MessageCircle className="h-4 w-4" /> Ask teachers to choose</button>
      </div>
      {message && <p role="status" className={`text-xs font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}
      {report && report.unresolved_total > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-slate-600">{report.unresolved_total} teachers have no subject. {rows.length} have a suggestion; {report.without_suggestion} have none and need to be asked or set by hand.</p>
          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || picked.size === 0} onClick={() => void apply([...picked])} className={buttonClass('primary', 'sm')}>Apply {picked.size} selected</button>
                <button type="button" disabled={busy} onClick={() => setPicked(new Set(rows.filter((s) => s.confidence === 'high').map((s) => s.candidate_id)))} className={buttonClass('secondary', 'sm')}>Select high confidence only</button>
                <button type="button" disabled={busy} onClick={() => setPicked(new Set())} className={buttonClass('secondary', 'sm')}>Clear</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr className="text-slate-500"><th className="py-1.5 pr-2"><span className="sr-only">Apply</span></th><th className="pr-2">Teacher</th><th className="pr-2">Now</th><th className="pr-2">Suggested</th><th className="pr-2">How sure</th><th className="pr-2">Why</th><th /></tr></thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.candidate_id} className="border-t border-slate-100 align-top">
                        <td className="py-1.5 pr-2"><input type="checkbox" checked={picked.has(s.candidate_id)} onChange={() => toggle(s.candidate_id)} aria-label={`Apply ${s.subject} to ${s.name}`} /></td>
                        <td className="pr-2 font-semibold text-slate-900">{s.name}</td>
                        <td className="pr-2 text-slate-500">{s.current || 'Blank'}</td>
                        <td className="pr-2 font-semibold">{s.subject}</td>
                        <td className="pr-2"><span className={`rounded-full border px-2 py-0.5 font-semibold ${CONF_STYLE[s.confidence]}`}>{s.confidence}</span></td>
                        <td className="pr-2 text-slate-600">{SOURCE_LABEL[s.source]}: {s.reason}{s.other.length > 0 && ` Other sources point to ${s.other.join(', ')}.`}</td>
                        <td><button type="button" disabled={busy} onClick={() => void apply([s.candidate_id])} className="font-semibold text-indigo-700 underline">Apply</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
