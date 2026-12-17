'use client';

import React, { useEffect, useState } from 'react';
import { AlarmClock, UserRound } from 'lucide-react';
import { useAdmin } from './adminContext';

export interface WorkspaceBadge { owner?: { id: string; name: string }; pending?: boolean; next_due?: string; overdue?: boolean; open: number }

/** Who is responsible for each candidate and when the next follow-up is, for the candidate list. */
export function useWorkspaceBadges(): Record<string, WorkspaceBadge> {
  const { schoolId } = useAdmin();
  const [badges, setBadges] = useState<Record<string, WorkspaceBadge>>({});
  useEffect(() => {
    if (!schoolId) return;
    let live = true;
    const load = () => fetch(`/api/workspace?school_id=${encodeURIComponent(schoolId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && d?.badges) setBadges(d.badges); })
      .catch(() => {});
    const start = window.setTimeout(load, 0);
    const every = window.setInterval(load, 120_000);
    return () => { live = false; window.clearTimeout(start); window.clearInterval(every); };
  }, [schoolId]);
  return badges;
}

const when = (iso: string) => {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return day(d) === day(new Date()) ? `today ${time}` : `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })} ${time}`;
};

export function WorkspaceChips({ badge, meId, hideOwner }: { badge?: WorkspaceBadge; meId?: string; hideOwner?: boolean }) {
  const owner = badge?.owner;
  return (
    <span className="flex flex-wrap items-center gap-1.5 mt-1">
      {!hideOwner && <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${owner ? (owner.id === meId ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-indigo-50 text-indigo-700 border-indigo-200') : 'bg-white text-slate-500 border-dashed border-slate-300'}`}>
        <UserRound className="w-3 h-3" /> {owner ? (owner.id === meId ? 'Yours' : owner.name) : 'Unassigned'}{badge?.pending ? ' · handover waiting' : ''}
      </span>}
      {badge?.next_due && (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${badge.overdue ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
          <AlarmClock className="w-3 h-3" /> {badge.overdue ? 'Overdue' : 'Follow up'} {when(badge.next_due)}
        </span>
      )}
    </span>
  );
}
