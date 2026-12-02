'use client';

import { useEffect, useState } from 'react';
import { LifeBuoy, LogOut } from 'lucide-react';
import { exitSupportMode, setViewAs, storedSchoolId } from '@/lib/supportMode';
import { roleHome } from '@/lib/postLogin';
import { rolesOf } from '@/lib/roles';
import { VIEW_AS_LEVELS } from '@/lib/permissions';
import type { School, UserRole } from '@/lib/types';

/**
 * The platform owner's support-mode bar. Shown only to the owner, on the school
 * dashboard and the reviewer console. Lets them step into the school as any of
 * its roles to see exactly the menu, pages and limits that role has.
 */
export default function ViewAsBar() {
  const [state, setState] = useState<{ support: boolean; viewAs: UserRole | null } | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const schoolId = storedSchoolId();

  useEffect(() => {
    let live = true;
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((me) => { if (live && me?.support) setState({ support: true, viewAs: me.view_as ?? null }); })
      .catch(() => { /* not signed in: nothing to show */ });
    if (schoolId) {
      fetch(`/api/schools?school_id=${encodeURIComponent(schoolId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (live && d?.school) setSchool(d.school); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, [schoolId]);

  if (!state?.support) return null;

  // One entry per access level, named the way this school names it.
  const choices = VIEW_AS_LEVELS.map((level) => {
    const def = rolesOf(school).find((r) => r.level === level);
    return { level, name: def?.name ?? level };
  });

  const change = async (value: string) => {
    setBusy(true);
    setError('');
    try {
      const level = value as UserRole | '';
      await setViewAs(schoolId, level || null);
      window.location.href = level ? roleHome(level) : '/admin';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch role.');
      setBusy(false);
    }
  };

  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <LifeBuoy className="w-5 h-5 text-amber-600 shrink-0" />
      <p className="flex-1 min-w-[12rem]">
        <strong className="font-semibold">Support mode:</strong>{' '}
        {school ? <>you are inside <strong>{school.name}</strong> as Edcruiter support. Your visit is in the school&apos;s activity log.</> : 'you are inside a school as Edcruiter support.'}
        {error && <span className="block text-rose-700 font-semibold">{error}</span>}
      </p>
      <label className="flex items-center gap-2 font-medium">
        View as
        <select
          value={state.viewAs ?? ''}
          disabled={busy || !schoolId}
          onChange={(e) => void change(e.target.value)}
          className="rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-sm text-slate-900"
        >
          <option value="">Support (platform owner)</option>
          {choices.map((c) => <option key={c.level} value={c.level}>{c.name}</option>)}
        </select>
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={async () => { await exitSupportMode(schoolId); window.location.href = '/superadmin'; }}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
      >
        <LogOut className="w-4 h-4" /> Exit support mode
      </button>
    </div>
  );
}
