'use client';

import React from 'react';
import Link from 'next/link';
import { UserX } from 'lucide-react';
import { readKept, useNotRespondingSuggestions } from './NotRespondingSuggestions';

/**
 * A small dashboard tile: how many candidates are set aside as Not responding,
 * and how many more the school's rule suggests. Links to the Not responding tab.
 */
export default function NotRespondingSummary({ schoolId }: { schoolId: string }) {
  const { data } = useNotRespondingSuggestions(schoolId);
  const setAside = data?.set_aside_count ?? 0;
  // People HR chose to keep (on the Candidates page) are not counted again.
  const suggested = data ? (() => { const kept = readKept(schoolId); return data.suggestions.filter((s) => !kept[s.candidate_id]).length; })() : 0;

  return (
    <Link
      href="/admin/candidates?tab=not_responding"
      className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 hover:border-indigo-300 transition-colors"
    >
      <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
        <UserX className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">
          {data ? `${setAside} not responding` : 'Not responding'}
        </span>
        <span className="block text-xs text-slate-500">
          {!data
            ? 'Loading…'
            : suggested > 0
              ? `${suggested} more ${suggested === 1 ? 'looks' : 'look'} unresponsive. Review on the Candidates page.`
              : 'Set aside because they did not answer. Nothing is deleted.'}
        </span>
      </span>
      <span className="text-sm text-indigo-700 font-medium shrink-0">View →</span>
    </Link>
  );
}
