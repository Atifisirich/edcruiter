'use client';

/**
 * The small card on the candidate's own page. It renders nothing unless the
 * feature is on and this application is not yet in an account. The page only
 * shows it between stages, never during one.
 */

import React from 'react';
import Link from 'next/link';
import { UserCheck } from 'lucide-react';
import { buttonClass } from '@/components/admin/ui';
import { useAccountState } from './useAccountState';

export default function AccountInvite({ className = '' }: { className?: string }) {
  const state = useAccountState();

  const claim = state?.enabled ? state.claim : null;
  if (!claim || claim.linked) return null;
  const has = !!state?.account || claim.account_exists;

  return (
    <div className={`bg-white border border-slate-200 rounded-2xl shadow-xs p-4 flex flex-wrap items-center justify-between gap-3 text-left ${className}`}>
      <div className="flex items-start gap-3 min-w-0">
        <span className="w-9 h-9 shrink-0 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <UserCheck className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">{has ? 'Add this application to your account' : 'Create your teacher account'}</p>
          <p className="text-xs text-slate-500">Optional. See your applications and their progress in one place.</p>
        </div>
      </div>
      <Link href="/teacher/account" className={buttonClass('secondary', 'sm')}>{has ? 'Add it' : 'Create account'}</Link>
    </div>
  );
}
