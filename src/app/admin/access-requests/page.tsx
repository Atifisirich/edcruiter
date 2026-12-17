'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, X } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Badge, Card, CardHeader, EmptyState, PageHeader, buttonClass, inputClass, selectClass } from '@/components/admin/ui';
import { isAdmin, seesEverything } from '@/lib/permissions';
import type { AccessRequest } from '@/lib/types';
import type { Capability } from '@/lib/capabilities';

interface Data { capabilities: Capability[]; granted: string[]; requests: AccessRequest[]; can_decide: boolean }

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/**
 * Management asks the school admin for the few things it cannot do yet, and
 * the admin allows or declines. What management has been allowed is listed
 * here, and the admin can take any of it back.
 */
export default function AccessRequestsPage() {
  const { schoolId, user, toast } = useAdmin();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState({ capability: '', reason: '' });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const q = `?school_id=${encodeURIComponent(schoolId)}`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/permission-requests${q}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Could not load.');
      setData(d);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [q]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once the page opens; state is set after the fetch resolves
    void load();
  }, [load]);

  const send = async (method: 'POST' | 'PATCH', body: Record<string, unknown>, done: string, key: string) => {
    setBusy(key);
    try {
      const res = await fetch(`/api/permission-requests${q}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'That did not work.');
      toast(done, 'success');
      await load();
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'That did not work.', 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  if (user && !isAdmin(user.role) && !seesEverything(user.role)) {
    return <PageHeader title="Access requests" description="Only the school admin and management use this page." />;
  }
  const admin = !!user && isAdmin(user.role);
  const label = (id: string) => data?.capabilities.find((c) => c.id === id)?.label ?? id;
  const pending = data?.requests.filter((r) => r.status === 'pending') ?? [];
  const past = data?.requests.filter((r) => r.status !== 'pending') ?? [];

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Access requests"
        description={admin
          ? 'Management can see and edit most things. For a few, they ask you first. Allow what you are comfortable with; you can take it back any time.'
          : 'A few things need the school admin to allow them first. Ask here, and you will be told when they decide.'}
      />
      {error && <p role="alert" className="text-sm font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}

      {!admin && data && (
        <Card>
          <CardHeader title="Ask the school admin" description="Choose what you need and say why. They are told straight away." />
          <div className="p-5 pt-0 space-y-3">
            <select className={selectClass} value={ask.capability} onChange={(e) => setAsk({ ...ask, capability: e.target.value })} aria-label="What you need">
              <option value="">Choose what you need…</option>
              {data.capabilities.filter((c) => !data.granted.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            {ask.capability && <p className="text-xs text-slate-500">{data.capabilities.find((c) => c.id === ask.capability)?.allows}</p>}
            <input className={inputClass} value={ask.reason} maxLength={300} placeholder="Why you need it (optional)" onChange={(e) => setAsk({ ...ask, reason: e.target.value })} />
            <button
              type="button"
              disabled={!ask.capability || busy === 'ask'}
              className={buttonClass('primary', 'sm')}
              onClick={async () => { if (await send('POST', ask, 'Sent to the school admin.', 'ask')) setAsk({ capability: '', reason: '' }); }}
            >
              <KeyRound className="w-4 h-4" /> {busy === 'ask' ? 'Sending…' : 'Ask for permission'}
            </button>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title={admin ? 'Waiting for you' : 'Waiting for the school admin'} />
        <div className="p-5 pt-0 space-y-3">
          {data && pending.length === 0 && <EmptyState Icon={KeyRound} title="Nothing waiting" description={admin ? 'No one is asking for anything right now.' : 'You have no open requests.'} />}
          {pending.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-slate-900">{label(r.capability)}</p>
                <Badge tone="amber">Waiting</Badge>
                <span className="text-xs text-slate-500">{r.requested_by.name} · {when(r.requested_at)}</span>
              </div>
              <p className="text-sm text-slate-600">{data?.capabilities.find((c) => c.id === r.capability)?.allows}</p>
              {r.reason && <p className="text-sm text-slate-800">“{r.reason}”</p>}
              {admin && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input className={`${inputClass} flex-1 min-w-[10rem]`} placeholder="Note to management (optional)" maxLength={300} value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                  <button type="button" disabled={!!busy} className={buttonClass('primary', 'sm')} onClick={() => void send('PATCH', { id: r.id, decision: 'approve', note: notes[r.id] }, 'Allowed. Management can do this now.', r.id)}>
                    <Check className="w-4 h-4" /> Allow
                  </button>
                  <button type="button" disabled={!!busy} className={buttonClass('secondary', 'sm')} onClick={() => void send('PATCH', { id: r.id, decision: 'decline', note: notes[r.id] }, 'Declined.', r.id)}>
                    <X className="w-4 h-4" /> Decline
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="What management is allowed" description="On top of seeing everything and adding or editing." />
        <div className="p-5 pt-0 space-y-2">
          {data && data.granted.length === 0 && <p className="text-sm text-slate-500">Nothing extra yet.</p>}
          {data?.granted.map((id) => (
            <div key={id} className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5">
              <span className="text-sm font-semibold text-emerald-900">{label(id)}</span>
              {admin && (
                <button type="button" disabled={!!busy} className={buttonClass('secondary', 'sm')} onClick={() => void send('PATCH', { revoke: id }, 'Taken back.', `revoke-${id}`)}>
                  Take back
                </button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {past.length > 0 && (
        <Card>
          <CardHeader title="Earlier requests" />
          <ul className="p-5 pt-0 space-y-2 text-sm">
            {past.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">{label(r.capability)}</span>
                <Badge tone={r.status === 'approved' ? 'emerald' : 'rose'}>{r.status === 'approved' ? 'Allowed' : 'Declined'}</Badge>
                <span className="text-xs text-slate-500">{r.requested_by.name} · {r.decided_by ? `${r.decided_by.name}, ` : ''}{r.decided_at ? when(r.decided_at) : ''}</span>
                {r.note && <span className="text-slate-600">“{r.note}”</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
