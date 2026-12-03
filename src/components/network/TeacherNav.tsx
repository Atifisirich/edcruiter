'use client';

/** The teacher network's own bar: feed, people, messages, notifications and me, with counts. Hidden when not signed in. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Home, MessageSquare, UserCircle2, Users } from 'lucide-react';
import { netApi } from './api';

interface Counts { unread: number; messages: number; requests: number }

const ITEMS = [
  { href: '/network', label: 'Feed', Icon: Home, count: null },
  { href: '/people', label: 'People', Icon: Users, count: 'requests' },
  { href: '/messages', label: 'Messages', Icon: MessageSquare, count: 'messages' },
  { href: '/notifications', label: 'Alerts', Icon: Bell, count: 'unread' },
  { href: '/teacher/account', label: 'Me', Icon: UserCircle2, count: null },
] as const;

export default function TeacherNav() {
  const path = usePathname();
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => netApi<Counts>('/api/network/notifications').then((c) => { if (alive) setCounts(c); }).catch(() => { if (alive) setCounts(null); });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [path]);

  if (!counts) return null;
  return (
    <nav aria-label="Teacher network" className="bg-white border-b border-slate-200">
      <ul className="max-w-6xl mx-auto px-2 flex justify-around sm:justify-center sm:gap-2">
        {ITEMS.map(({ href, label, Icon, count }) => {
          const n = count ? counts[count] : 0;
          const active = path === href || (href !== '/network' && path?.startsWith(href));
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? 'page' : undefined} className={`relative flex flex-col sm:flex-row items-center gap-0.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-3 text-[11px] sm:text-sm font-semibold border-b-2 ${active ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>
                <span className="relative">
                  <Icon className="w-5 h-5" />
                  {n > 0 && <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center" aria-label={`${n} new`}>{n > 99 ? '99+' : n}</span>}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
