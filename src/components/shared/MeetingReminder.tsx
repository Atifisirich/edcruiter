'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Video, X } from 'lucide-react';
import { inReminderWindow, minutesUntil } from '@/lib/interviewReminder';

interface Upcoming { id: string; candidate_name: string; round: string; scheduled_at: string; meeting_link: string }

const SEEN_KEY = 'edc_meeting_reminded';
const SNOOZE_MS = 60_000;

function readSeen(): string[] {
  try { return JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
}
function remember(id: string) {
  try { window.localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...readSeen(), id])].slice(-100))); } catch { /* private mode */ }
}

/**
 * A card at the bottom right, 5 minutes before an interview you take or booked.
 * It stays until you dismiss it or the meeting starts. Shown once per interview
 * (remembered in this browser). Checks every 30 seconds.
 */
export default function MeetingReminder({ schoolId }: { schoolId: string }) {
  const [upcoming, setUpcoming] = useState<Upcoming[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [snoozed, setSnoozed] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/interviews/upcoming?school_id=${encodeURIComponent(schoolId)}&minutes=10`);
      if (!res.ok) return;
      const data = await res.json();
      setUpcoming(data.interviews || []);
    } catch { /* try again in 30 seconds */ }
  }, [schoolId]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const t = window.setInterval(() => void load(), 30_000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [load]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(t);
  }, []);

  const when = new Date(now);
  const visible = upcoming.filter((u) =>
    inReminderWindow(u.scheduled_at, when) &&
    !hidden.includes(u.id) &&
    !readSeen().includes(u.id) &&
    (snoozed[u.id] ?? 0) <= now
  );
  if (visible.length === 0) return null;

  const dismiss = (id: string) => { remember(id); setHidden((h) => [...h, id]); };

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-3 w-80 max-w-[calc(100vw-2rem)]" role="region" aria-label="Meeting reminders">
      {visible.map((u) => {
        const mins = Math.max(1, Math.ceil(minutesUntil(u.scheduled_at, when)));
        return (
          <div key={u.id} role="alert" className="rounded-xl border border-indigo-200 bg-white shadow-xl p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Interview in {mins} minute{mins === 1 ? '' : 's'}</p>
                <p className="text-sm text-slate-600 break-words">{u.candidate_name}, {u.round.replace(/_/g, ' ')}</p>
              </div>
              <button type="button" aria-label="Dismiss" onClick={() => dismiss(u.id)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-3 flex gap-2">
              <a
                href={u.meeting_link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => dismiss(u.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <Video className="w-4 h-4" /> Join meeting
              </a>
              <button type="button" onClick={() => setSnoozed((s) => ({ ...s, [u.id]: Date.now() + SNOOZE_MS }))} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Snooze</button>
              <button type="button" onClick={() => dismiss(u.id)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer">Dismiss</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
