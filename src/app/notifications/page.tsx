'use client';

/** Everything that happened for the teacher: requests, endorsements, comments, invitations. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Bell, Building2, MessageCircle, ThumbsUp, UserPlus, Users } from 'lucide-react';
import { buttonClass } from '@/components/admin/ui';
import { netApi, NetApiError, timeAgo } from '@/components/network/api';
import TeacherNav from '@/components/network/TeacherNav';

interface Item { id: string; type: string; text: string; link: string; read: boolean; created_at: string }

const ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  connection_request: UserPlus, connection_accepted: Users, endorsement: ThumbsUp, recommendation: Award,
  comment: MessageCircle, school_invite: Building2, certificate: Award,
};

export default function NotificationsPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    netApi<{ notifications: Item[] }>('/api/network/notifications?full=1')
      .then((d) => {
        if (!alive) return;
        setItems(d.notifications);
        // Seen now: the bell clears.
        if (d.notifications.some((n) => !n.read)) void netApi('/api/network/notifications', 'POST', { action: 'read_all' }).catch(() => undefined);
      })
      .catch((e) => { if (!alive) return; if (e instanceof NetApiError && e.status === 401) setSignedOut(true); else setError(e.message); });
    return () => { alive = false; };
  }, []);

  if (signedOut) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-black text-slate-900">Notifications</h1>
        <Link href="/teacher/account" className={buttonClass('primary')}>Sign in</Link>
      </div>
    );
  }

  return (
    <>
      <TeacherNav />
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-5">
        <h1 className="text-2xl font-black text-slate-900">Notifications</h1>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        {!items ? <p className="text-slate-500">Loading…</p> : items.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <Bell className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-slate-600">Nothing yet. When teachers connect, endorse you or comment, and when schools invite you, it shows here.</p>
          </div>
        ) : (
          <ul className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
            {items.map((n) => {
              const Icon = ICON[n.type] ?? Bell;
              return (
                <li key={n.id}>
                  <Link href={n.link || '/network'} className={`flex gap-3 p-4 hover:bg-slate-50 ${n.read ? '' : 'bg-indigo-50/60'}`}>
                    <span className="w-9 h-9 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></span>
                    <div className="min-w-0">
                      <p className={`text-sm ${n.read ? 'text-slate-700' : 'text-slate-900 font-semibold'}`}>{n.text}</p>
                      <p className="text-xs text-slate-500">{timeAgo(n.created_at)}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
