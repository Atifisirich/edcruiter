'use client';

/** Super admin: one switch for which system runs every school's AI screening calls. Takes effect on the next call. */

import React, { useEffect, useState } from 'react';
import { Loader2, PhoneCall } from 'lucide-react';

interface State { engine: 'vobiz' | 'sarvam'; ready: { vobiz: boolean; sarvam: boolean }; changed_by: string | null; changed_at: string | null }

const OPTIONS = [
  { value: 'vobiz', title: 'Own calling (Vobiz)', note: 'Our number +91 80642 70747, Sarvam speech and AI. About ₹1.6–2 a minute.' },
  { value: 'sarvam', title: "Sarvam's voice agent", note: "Sarvam's ready-made agent and number. About ₹3.9 a minute. The backup if own calling has trouble." },
] as const;

export default function CallEngineSwitch() {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/superadmin/call-engine').then((r) => r.json()).then((d) => { if (d.engine) setState(d); else setError(d.error || 'Could not load.'); })
      .catch(() => setError('Could not load.'));
  }, []);

  const choose = async (engine: State['engine']) => {
    if (!state || engine === state.engine) return;
    if (!window.confirm(engine === 'vobiz' ? 'Switch all AI screening calls to own calling (Vobiz)?' : "Switch all AI screening calls back to Sarvam's voice agent?")) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/superadmin/call-engine', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ engine }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not switch.');
      setState(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <PhoneCall className="w-5 h-5 text-indigo-600" />
        <h2 className="text-lg font-bold text-slate-900">AI calling system</h2>
        {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-500" />}
      </div>
      <p className="text-sm text-slate-600">Which system makes every school's AI screening calls. A change applies from the next call; calls already in progress finish as they started.</p>
      {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
      {!state ? (
        !error && <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
      ) : (
        <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="AI calling system">
          {OPTIONS.map((o) => {
            const on = state.engine === o.value;
            const ready = state.ready[o.value];
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy || !ready}
                onClick={() => choose(o.value)}
                className={`text-left rounded-xl border-2 p-4 transition-colors ${on ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'} disabled:opacity-60 disabled:cursor-not-allowed`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{o.title}</span>
                  {on && <span className="text-xs font-bold text-white bg-indigo-600 rounded-full px-2 py-0.5">In use</span>}
                </span>
                <span className="block text-xs text-slate-600 mt-1">{ready ? o.note : 'Not set up on the server.'}</span>
              </button>
            );
          })}
        </div>
      )}
      {state?.changed_by && state.changed_at && (
        <p className="text-xs text-slate-500">Last changed by {state.changed_by} on {new Date(state.changed_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.</p>
      )}
    </section>
  );
}
