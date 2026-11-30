'use client';

/** The way in to the account from the teacher page. Hidden while the feature is off. */

import React from 'react';
import Link from 'next/link';
import { ArrowRight, UserCheck } from 'lucide-react';
import { useAccountState } from './useAccountState';

export default function AccountLink() {
  const state = useAccountState();
  if (!state?.enabled) return null;

  return (
    <Link href="/teacher/account" className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:border-indigo-200 hover:shadow-md transition-all flex items-start gap-4">
      <span className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
        <UserCheck className="w-5 h-5" />
      </span>
      <span className="min-w-0 space-y-1">
        <span className="block text-lg font-extrabold text-slate-900">Your teacher account</span>
        <span className="block text-sm text-slate-500">
          {state.account ? `Signed in as ${state.account.name}. See your applications and profile.` : 'Sign in to see your applications in one place.'}
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-600">
          {state.account ? 'Open my account' : 'Sign in'} <ArrowRight className="w-4 h-4" />
        </span>
      </span>
    </Link>
  );
}
