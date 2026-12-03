'use client';

/**
 * The teacher's own top bar, used across the whole site once a teacher is
 * signed in: logo, search, Home, My network, Jobs, Messaging, Notifications
 * and Me. The school-facing site menu does not show; signing out leaves.
 * Signed out on a teacher page, a short bar with sign-in.
 */

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Award, Bell, Bookmark, Briefcase, ChevronDown, Home, LogOut, MessageSquare, Search, Settings, Users } from 'lucide-react';
import BrandMark from '@/components/shared/BrandMark';
import { netApi, NetApiError } from './api';
import { setTeacherMode, teacherSignOut } from './teacherMode';

interface Bar {
  unread: number;
  messages: number;
  requests: number;
  me: { name: string; handle: string | null; photo: string };
}

const ITEMS = [
  { href: '/network', label: 'Home', Icon: Home, count: null, exact: true },
  { href: '/people', label: 'My network', Icon: Users, count: 'requests', exact: false },
  { href: '/network/jobs', label: 'Jobs', Icon: Briefcase, count: null, exact: false },
  { href: '/messages', label: 'Messaging', Icon: MessageSquare, count: 'messages', exact: false },
  { href: '/notifications', label: 'Notifications', Icon: Bell, count: 'unread', exact: false },
] as const;

export function Avatar({ name, photo, size = 'w-6 h-6 text-xs' }: { name: string; photo: string; size?: string }) {
  return (
    <span className={`${size} rounded-full bg-indigo-100 text-indigo-700 inline-flex items-center justify-center font-bold overflow-hidden shrink-0`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : (name.charAt(0) || '?').toUpperCase()}
    </span>
  );
}

export default function TeacherNav() {
  const path = usePathname();
  const router = useRouter();
  const [bar, setBar] = useState<Bar | null | 'out'>(null);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = () => netApi<Bar>('/api/network/notifications')
      .then((b) => { if (!alive) return; setBar(b); setTeacherMode(true); })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof NetApiError && e.status === 401) { setTeacherMode(false); setBar('out'); }
      });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [path]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  if (bar === 'out') {
    return (
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-3">
          <Link href="/teachers" aria-label="Edcruiter for teachers"><BrandMark size="sm" /></Link>
          <span className="flex-1" />
          <Link href="/teacher/account?join=1" className="text-sm font-semibold text-slate-700 hover:text-slate-900 px-3 py-2">Join free</Link>
          <Link href="/teacher/account" className="text-sm font-bold text-indigo-700 border border-indigo-600 rounded-full px-4 py-1.5 hover:bg-indigo-50">Sign in</Link>
        </div>
      </header>
    );
  }

  const me = bar?.me;
  const isActive = (href: string, exact: boolean) => (exact ? path === href : path === href || !!path?.startsWith(`${href}/`));
  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    router.push(term ? `/people?q=${encodeURIComponent(term)}` : '/people?tab=find');
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 flex items-center gap-2 sm:gap-3 h-14">
        <Link href="/network" aria-label="Edcruiter home feed" className="shrink-0">
          <span className="w-9 h-9 rounded-lg bg-indigo-600 text-white font-black text-lg flex items-center justify-center">E</span>
        </Link>
        <form role="search" onSubmit={search} className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search teachers"
            aria-label="Search teachers"
            className="w-full h-9 rounded-md bg-slate-100 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </form>
        <span className="flex-1 hidden md:block" />
        <nav aria-label="Teacher network" className="hidden md:flex items-stretch h-full">
          {ITEMS.map(({ href, label, Icon, count, exact }) => (
            <NavItem key={href} href={href} label={label} Icon={Icon} n={count && bar ? bar[count] : 0} active={isActive(href, exact)} />
          ))}
        </nav>
        <div ref={menuRef} className="relative h-full flex items-stretch">
          <button
            type="button"
            onClick={() => setMenu(!menu)}
            aria-expanded={menu}
            aria-haspopup="menu"
            className={`flex flex-col items-center justify-center px-2 sm:px-3 text-xs border-b-2 ${path === '/teacher/account' ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
          >
            {me ? <Avatar name={me.name} photo={me.photo} /> : <span className="w-6 h-6 rounded-full bg-slate-200 animate-pulse" />}
            <span className="hidden md:inline-flex items-center gap-0.5 mt-0.5">Me <ChevronDown className="w-3 h-3" /></span>
          </button>
          {menu && me && (
            <div role="menu" className="absolute right-0 top-full mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-50">
              <div className="px-4 pb-3 border-b border-slate-100 space-y-3">
                <div className="flex items-center gap-3">
                  <Avatar name={me.name} photo={me.photo} size="w-12 h-12 text-lg" />
                  <p className="font-bold text-slate-900 truncate">{me.name}</p>
                </div>
                <Link href={me.handle ? `/t/${me.handle}` : '/teacher/account#profile-page'} onClick={() => setMenu(false)} className="block text-center text-sm font-semibold text-indigo-700 border border-indigo-600 rounded-full py-1 hover:bg-indigo-50">
                  {me.handle ? 'View profile' : 'Set up my profile page'}
                </Link>
              </div>
              <MenuLink href="/teacher/account" Icon={Settings} onClick={() => setMenu(false)}>Account and applications</MenuLink>
              <MenuLink href="/network/jobs?saved=1" Icon={Bookmark} onClick={() => setMenu(false)}>Saved jobs</MenuLink>
              <MenuLink href="/courses" Icon={Award} onClick={() => setMenu(false)}>Courses and certificates</MenuLink>
              <button type="button" role="menuitem" onClick={() => void teacherSignOut()} className="w-full flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 border-t border-slate-100 mt-1">
                <LogOut className="w-4 h-4" /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
      {/* Phones: the same places as a row under the search. */}
      <nav aria-label="Teacher network" className="md:hidden border-t border-slate-100 flex justify-around">
        {ITEMS.map(({ href, label, Icon, count, exact }) => (
          <NavItem key={href} href={href} label={label === 'My network' ? 'Network' : label === 'Notifications' ? 'Alerts' : label === 'Messaging' ? 'Messages' : label} Icon={Icon} n={count && bar ? bar[count] : 0} active={isActive(href, exact)} />
        ))}
      </nav>
    </header>
  );
}

function NavItem({ href, label, Icon, n, active }: { href: string; label: string; Icon: typeof Home; n: number; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`relative flex flex-col items-center justify-center min-w-16 md:min-w-20 px-1 py-1.5 md:py-0 text-[11px] md:text-xs border-b-2 ${active ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
    >
      <span className="relative">
        <Icon className="w-5 h-5 md:w-6 md:h-6" />
        {n > 0 && <span className="absolute -top-1 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center" aria-label={`${n} new`}>{n > 99 ? '99+' : n}</span>}
      </span>
      <span className="mt-0.5 whitespace-nowrap">{label}</span>
    </Link>
  );
}

function MenuLink({ href, Icon, onClick, children }: { href: string; Icon: typeof Home; onClick: () => void; children: React.ReactNode }) {
  return (
    <Link href={href} role="menuitem" onClick={onClick} className="flex items-center gap-3 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
      <Icon className="w-4 h-4" /> {children}
    </Link>
  );
}
