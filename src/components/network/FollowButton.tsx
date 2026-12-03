'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { netApi, NetApiError } from './api';

/** Follow a school to hear about its new jobs. Signed-out teachers are sent to sign in. */
export default function FollowButton({ schoolId, initial, signedIn }: { schoolId: string; initial: boolean; signedIn: boolean }) {
  const [following, setFollowing] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!signedIn) {
    return (
      <Link href="/teacher/account" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700">
        <Bell className="w-4 h-4" /> Sign in to follow
      </Link>
    );
  }

  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await netApi<{ following: boolean }>('/api/network/me', 'POST', { action: following ? 'unfollow' : 'follow', school_id: schoolId });
      setFollowing(r.following);
    } catch (e) {
      setError(e instanceof NetApiError ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={following}
        className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-60 ${following ? 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-50' : 'bg-indigo-600 text-white hover:bg-indigo-700'}`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : following ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
        {following ? 'Following' : 'Follow for new jobs'}
      </button>
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    </div>
  );
}
