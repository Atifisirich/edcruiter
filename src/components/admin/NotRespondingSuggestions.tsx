'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, Loader2, UserX } from 'lucide-react';
import type { NotRespondingSuggestion } from '@/lib/notResponding';
import { buttonClass } from './ui';

/** People HR chose to keep stay out of the suggestions for this long. */
const KEEP_FOR_MS = 14 * 86_400_000;
const keptKey = (schoolId: string) => `edc-nr-kept-${schoolId}`;

export function readKept(schoolId: string): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(keptKey(schoolId)) || '{}') as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, at]) => typeof at === 'number' && now - at < KEEP_FOR_MS));
  } catch {
    return {};
  }
}

/** The school's suggestions for Not responding, as the API gives them. */
export function useNotRespondingSuggestions(schoolId: string | undefined | null) {
  const [data, setData] = useState<{ suggestions: NotRespondingSuggestion[]; set_aside_count: number; enabled: boolean } | null>(null);
  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      const r = await fetch(`/api/candidates/not-responding?school_id=${encodeURIComponent(schoolId)}&suggest=1`);
      if (!r.ok) return;
      const d = await r.json();
      setData({ suggestions: d.suggestions ?? [], set_aside_count: d.set_aside_count ?? 0, enabled: !!d.rule?.enabled });
    } catch { /* nothing shown; the list itself is unaffected */ }
  }, [schoolId]);
  useEffect(() => {
    const start = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(start);
  }, [load]);
  return { data, reload: load };
}

/**
 * A calm banner on the candidates page when the school's rule finds people who
 * look unresponsive. Opening it lists them with the reasons, all ticked; HR
 * moves the ticked ones to Not responding, or keeps them. Nothing moves on its own.
 */
export default function NotRespondingSuggestions({
  schoolId,
  canMove,
  onMove,
  reloadKey,
}: {
  schoolId: string;
  canMove: boolean;
  /** Moves these candidates to Not responding (the existing set-aside). Returns how many moved. */
  onMove: (ids: string[]) => Promise<number>;
  /** Change this to check again (for example after people were moved). */
  reloadKey?: unknown;
}) {
  const { data, reload } = useNotRespondingSuggestions(schoolId);
  // Check again when reloadKey changes (not on first show: the hook already loads then).
  const lastKey = useRef(reloadKey);
  useEffect(() => {
    if (lastKey.current === reloadKey) return;
    lastKey.current = reloadKey;
    void reload();
  }, [reloadKey, reload]);

  const [kept, setKept] = useState<Record<string, number>>({});
  useEffect(() => {
    const start = window.setTimeout(() => setKept(readKept(schoolId)), 0);
    return () => window.clearTimeout(start);
  }, [schoolId]);

  const list = useMemo(() => (data?.suggestions ?? []).filter((s) => !kept[s.candidate_id]), [data, kept]);
  const [open, setOpen] = useState(false);
  // Unticked people; everyone else is ticked.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  if (!canMove || list.length === 0) return null;

  const ticked = list.filter((s) => !unticked.has(s.candidate_id));
  const toggle = (id: string) => setUnticked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const keep = (ids: string[]) => {
    const next = { ...readKept(schoolId) };
    for (const id of ids) next[id] = Date.now();
    try { window.localStorage.setItem(keptKey(schoolId), JSON.stringify(next)); } catch { /* kept for this visit only */ }
    setKept(next);
  };

  const move = async () => {
    if (!ticked.length) return;
    setBusy(true);
    try {
      const moved = await onMove(ticked.map((s) => s.candidate_id));
      if (moved) {
        // The ones HR left unticked were looked at and kept.
        const left = list.filter((s) => unticked.has(s.candidate_id)).map((s) => s.candidate_id);
        if (left.length) keep(left);
        setUnticked(new Set());
        setOpen(false);
        await reload();
      }
    } finally {
      setBusy(false);
    }
  };

  const n = list.length;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
        <UserX className="w-4 h-4 text-slate-500 shrink-0" />
        <p className="flex-1 min-w-[12rem] text-slate-700">
          <strong className="text-slate-900">{n} {n === 1 ? 'candidate looks' : 'candidates look'} unresponsive.</strong>{' '}
          <span className="text-slate-500">Suggested by your rule. Nothing moves unless you confirm.</span>
        </p>
        <button type="button" onClick={() => setOpen((v) => !v)} className={buttonClass('secondary', 'sm')} aria-expanded={open}>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} {open ? 'Hide' : 'Review'}
        </button>
      </div>

      {open && (
        <div className="border-t border-slate-100">
          <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {list.map((s) => (
              <li key={s.candidate_id} className="flex items-start gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  checked={!unticked.has(s.candidate_id)}
                  onChange={() => toggle(s.candidate_id)}
                  aria-label={`Move ${s.name}`}
                  className="mt-1 w-4 h-4 accent-indigo-600 cursor-pointer"
                />
                <span className="min-w-0 flex-1">
                  <Link href={`/admin/candidates/${s.candidate_id}`} className="block font-semibold text-slate-900 hover:text-indigo-700 truncate">{s.name}</Link>
                  <span className="block text-xs text-slate-500">{s.reasons.join(' · ')}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/60">
            <span className="text-xs text-slate-500 flex-1">{ticked.length} of {n} ticked</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => { keep(list.map((s) => s.candidate_id)); setOpen(false); }}
              className={buttonClass('ghost', 'sm')}
              title="Hide these suggestions for two weeks"
            >
              Keep them
            </button>
            <button type="button" disabled={busy || ticked.length === 0} onClick={() => void move()} className={buttonClass('primary', 'sm')}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserX className="w-4 h-4" />} Move to Not responding
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
