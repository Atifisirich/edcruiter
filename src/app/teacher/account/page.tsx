'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { buttonClass, Card } from '@/components/admin/ui';
import { errorText, teacherApi, type AccountState } from '@/components/teacherAccounts/api';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import TeacherNav from '@/components/network/TeacherNav';
import SignedIn from '@/components/teacherAccounts/SignedIn';
import SignedOut from '@/components/teacherAccounts/SignedOut';

export default function TeacherAccountPage() {
  return (
    <Suspense fallback={null}>
      <TeacherAccount />
    </Suspense>
  );
}

function TeacherAccount() {
  // Set by the link in the confirmation email: 1 done, signin (sign in first), 0 bad link.
  const params = useSearchParams();
  const verified = params.get('verified');
  // /teacher/account?join=1 opens the free sign-up form.
  const startWith = params.get('join') === '1' ? 'join' : 'signin';
  const [state, setState] = useState<AccountState | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    teacherApi<AccountState>('')
      .then((s) => { setState(s); setError(''); })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-16">
      {state?.account && <TeacherNav />}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
        {verified === '1' && <OkNote>Your email is confirmed.</OkNote>}
        {verified === 'signin' && <ErrorNote>Your email is not confirmed yet. Sign in here, then open the link in the email again.</ErrorNote>}
        {verified === '0' && <ErrorNote>That confirmation link no longer works. Sign in and send a new one.</ErrorNote>}
        {error && (
          <div className="space-y-3">
            <ErrorNote>{error}</ErrorNote>
            <button type="button" onClick={load} className={buttonClass('secondary', 'sm')}>Try again</button>
          </div>
        )}
        {!state ? (
          !error && <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" aria-label="Loading your account" />
        ) : !state.enabled ? (
          <Card className="text-center space-y-3">
            <h1 className="text-lg font-bold text-slate-900">Teacher accounts are not available yet</h1>
            <p className="text-sm text-slate-500">You can still browse jobs and use the application link your school sent you.</p>
            <Link href="/jobs" className={buttonClass('primary')}>See open jobs</Link>
          </Card>
        ) : state.account ? (
          <SignedIn key={state.account.id} me={state.account} claim={state.claim} onChanged={load} />
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-center">{startWith === 'join' && !state.claim ? 'Your free teacher profile' : 'Your teacher account'}</h1>
            <SignedOut claim={state.claim} onSignedIn={load} startWith={startWith} />
          </>
        )}
      </div>
    </div>
  );
}
