'use client';

/** On a teacher's page: Connect and Message for signed-in teachers, and how many connections they have. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, MessageSquare, UserPlus, Users } from 'lucide-react';
import { buttonClass } from '@/components/admin/ui';
import { netApi } from './api';

type State = 'none' | 'sent' | 'received' | 'connected' | 'self';
interface Data { signed_in: boolean; own: boolean; connection: State; connections: number }

export default function ConnectBar({ handle, name }: { handle: string; name: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    netApi<Data>(`/api/network/people?handle=${encodeURIComponent(handle)}`).then((d) => { if (alive) setData(d); }).catch(() => undefined);
    return () => { alive = false; };
  }, [handle]);

  if (!data) return null;
  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await netApi<{ state: State }>('/api/network/connections', 'POST', { action: 'connect', handle });
      setData({ ...data, connection: r.state, connections: data.connections + (r.state === 'connected' ? 1 : 0) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="inline-flex items-center gap-1 text-sm text-slate-500"><Users className="w-4 h-4" />{data.connections} connection{data.connections === 1 ? '' : 's'}</span>
      {!data.own && !data.signed_in && <Link href="/teacher/account?join=1" className={buttonClass('primary', 'sm')}><UserPlus className="w-4 h-4" /> Join to connect</Link>}
      {!data.own && data.signed_in && data.connection === 'none' && (
        <button type="button" disabled={busy} onClick={connect} className={buttonClass('primary', 'sm')}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Connect</button>
      )}
      {data.connection === 'received' && <button type="button" disabled={busy} onClick={connect} className={buttonClass('primary', 'sm')}>Accept request</button>}
      {data.connection === 'sent' && <span className="text-sm text-slate-500">Request sent</span>}
      {data.connection === 'connected' && (
        <Link href={`/messages?to=${encodeURIComponent(handle)}&name=${encodeURIComponent(name)}`} className={buttonClass('secondary', 'sm')}><MessageSquare className="w-4 h-4" /> Message</Link>
      )}
      {error && <p role="alert" className="w-full text-xs text-rose-700">{error}</p>}
    </div>
  );
}
