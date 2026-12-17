'use client';

/**
 * One short screen shown before the test opens: create the free Edcruiter
 * account (name, email and phone already filled from what the school has,
 * only a password to choose), or sign in if one exists. The application is
 * linked to the account, then the page carries on.
 */

import React, { useState } from 'react';
import Link from 'next/link';
import { Loader2, UserCheck } from 'lucide-react';
import { inputClass } from '@/components/auth/AuthShell';
import { buttonClass } from '@/components/admin/ui';
import { errorText, teacherApi, TeacherApiError, type AccountState } from '@/components/teacherAccounts/api';
import { ErrorNote, labelClass, PasswordField } from '@/components/teacherAccounts/parts';

type Props = {
  state: AccountState;
  name: string;
  email: string;
  phone: string;
  schoolName: string;
  /** Called once the application is in the account. */
  onDone: () => void;
};

export default function AccountGate({ state, name, email, phone, schoolName, onDone }: Props) {
  const claim = state.claim;
  const hasAccount = !!state.account || !!claim?.account_exists;
  const [mode, setMode] = useState<'create' | 'signin'>(hasAccount ? 'signin' : 'create');
  const realEmail = email && !email.toLowerCase().endsWith('.local') ? email : '';
  const [typedEmail, setTypedEmail] = useState('');
  const [identifier, setIdentifier] = useState(realEmail || phone || '');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(hasAccount ? 'You already have an Edcruiter account. Sign in to continue.' : '');

  const link = () => teacherApi<{ linked: boolean }>('/link', 'POST');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'create' && !accepted) {
      setError('Please tick the box to accept the terms and privacy policy.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'create') {
        await teacherApi('/signup', 'POST', {
          password,
          ...(!realEmail && typedEmail.trim() ? { email: typedEmail.trim() } : {}),
          accept_terms: true,
        });
      } else {
        if (!state.account) await teacherApi('/login', 'POST', { identifier: identifier.trim(), password });
        const res = await link();
        if (!res.linked) {
          setError('This application already belongs to a different account. Sign in with that account.');
          return;
        }
      }
      onDone();
    } catch (err) {
      if (mode === 'create' && err instanceof TeacherApiError && err.status === 409) {
        setNotice(err.message);
        setMode('signin');
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const signedInAs = state.account?.name;

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xs p-6 space-y-4 text-left">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 shrink-0 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><UserCheck className="w-5 h-5" /></span>
          <div>
            <h1 className="text-lg font-black text-slate-900">
              {mode === 'create' ? 'Create your Edcruiter account to start your interview' : 'Sign in to start your interview'}
            </h1>
            <p className="text-sm text-slate-500">
              {schoolName ? `${schoolName} uses Edcruiter for interviews. ` : ''}It is free and takes a few seconds.
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {notice && <p className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900">{notice}</p>}
          <ErrorNote>{error}</ErrorNote>

          {mode === 'create' ? (
            <>
              <dl className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-sm space-y-1">
                {name && <div className="flex justify-between gap-3"><dt className="text-slate-500">Name</dt><dd className="font-semibold text-slate-900 text-right break-words">{name}</dd></div>}
                {phone && <div className="flex justify-between gap-3"><dt className="text-slate-500">Mobile</dt><dd className="font-semibold text-slate-900 text-right">{phone}</dd></div>}
                {realEmail && <div className="flex justify-between gap-3"><dt className="text-slate-500">Email</dt><dd className="font-semibold text-slate-900 text-right break-all">{realEmail}</dd></div>}
              </dl>
              {!realEmail && (
                <label className={labelClass}>
                  Email (optional)
                  <input type="email" autoComplete="email" value={typedEmail} onChange={(e) => setTypedEmail(e.target.value)} className={`${inputClass} mt-1`} />
                </label>
              )}
              <PasswordField label="Choose a password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 8 characters." />
              <label className="flex items-start gap-2.5 text-sm text-slate-600 cursor-pointer">
                <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
                <span>
                  I accept the{' '}
                  <Link href="/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">terms</Link>
                  {' '}and the{' '}
                  <Link href="/privacy" target="_blank" className="text-indigo-600 font-semibold hover:underline">privacy policy</Link>.
                </span>
              </label>
            </>
          ) : state.account ? (
            <p className="text-sm text-slate-700">You are signed in as <strong>{signedInAs}</strong>. Add this application to your account to continue.</p>
          ) : (
            <>
              <label className={labelClass}>
                Email or phone number
                <input required autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={`${inputClass} mt-1`} />
              </label>
              <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
              <p className="text-sm"><Link href="/teacher/account/reset" className="text-indigo-600 font-semibold hover:underline">Forgot your password?</Link></p>
            </>
          )}

          <button type="submit" disabled={busy || (mode === 'create' && !accepted)} className={`${buttonClass('primary')} w-full`}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'create' ? (busy ? 'Creating…' : 'Create account and continue') : state.account ? 'Continue' : (busy ? 'Signing in…' : 'Sign in and continue')}
          </button>
        </form>

        {!state.account && (
          <p className="pt-3 border-t border-slate-200 text-sm text-center text-slate-600">
            {mode === 'create' ? 'Already have an account?' : 'New here?'}{' '}
            <button type="button" onClick={() => { setNotice(''); setError(''); setMode(mode === 'create' ? 'signin' : 'create'); }} className="text-indigo-600 font-semibold hover:underline cursor-pointer">
              {mode === 'create' ? 'Sign in' : 'Create your free account'}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
