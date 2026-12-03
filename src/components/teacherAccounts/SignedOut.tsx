'use client';

/** Signed out: sign in, join free (any teacher), or (when they came from an application link) create an account for it. */

import React, { useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { inputClass } from '@/components/auth/AuthShell';
import { buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { errorText, teacherApi, TeacherApiError, type Claim, type Me } from './api';
import { ErrorNote, labelClass, PasswordField } from './parts';

export default function SignedOut({ claim, onSignedIn, startWith }: { claim: Claim | null; onSignedIn: () => void; startWith?: 'join' | 'signin' }) {
  const canCreate = !!claim && !claim.linked && !claim.account_exists;
  const [mode, setMode] = useState<'create' | 'signin' | 'join'>(canCreate ? 'create' : startWith ?? 'signin');
  const [notice, setNotice] = useState('');

  if (mode === 'join' && !claim) {
    return <Join onSignedIn={onSignedIn} onSignIn={(why) => { setNotice(why); setMode('signin'); }} />;
  }

  if (mode === 'create' && claim && canCreate) {
    return (
      <CreateAccount
        claim={claim}
        onSignedIn={onSignedIn}
        onSignIn={(why) => { setNotice(why); setMode('signin'); }}
      />
    );
  }

  const claimNote = claim && !claim.linked && claim.account_exists
    ? `You already have an account. Sign in, then add your ${claim.school_name} application to it.`
    : claim?.linked
      ? `Your ${claim.school_name} application is already in an account. Sign in to see it.`
      : '';

  return (
    <SignIn
      note={notice || claimNote}
      onSignedIn={onSignedIn}
      onCreate={canCreate ? () => { setNotice(''); setMode('create'); } : !claim ? () => { setNotice(''); setMode('join'); } : undefined}
    />
  );
}

function SignIn({
  note,
  onSignedIn,
  onCreate,
}: {
  note: string;
  onSignedIn: () => void;
  onCreate?: () => void;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await teacherApi<{ account: Me }>('/login', 'POST', { identifier: identifier.trim(), password });
      onSignedIn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader title="Sign in" description="Use the email or phone number on your account." />
      <form onSubmit={submit} className="space-y-4">
        {note && <p className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900">{note}</p>}
        <ErrorNote>{error}</ErrorNote>
        <label className={labelClass}>
          Email or phone number
          <input required autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="text-sm text-center">
          <Link href="/teacher/account/reset" className="text-indigo-600 font-semibold hover:underline">Forgot your password?</Link>
        </p>
      </form>
      {onCreate && (
        <p className="mt-4 pt-4 border-t border-slate-200 text-sm text-center text-slate-600">
          New here?{' '}
          <button type="button" onClick={onCreate} className="text-indigo-600 font-semibold hover:underline cursor-pointer">Create your free account</button>
        </p>
      )}
    </Card>
  );
}

function CreateAccount({ claim, onSignedIn, onSignIn }: { claim: Claim; onSignedIn: () => void; onSignIn: (why: string) => void }) {
  const recordEmail = claim.email && !claim.email.toLowerCase().endsWith('.local') ? claim.email : '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accepted) {
      setError('Please tick the box to accept the terms and privacy policy.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await teacherApi<{ account: Me }>('/signup', 'POST', {
        password,
        ...(!recordEmail && email.trim() ? { email: email.trim() } : {}),
        accept_terms: true,
      });
      onSignedIn();
    } catch (err) {
      // 409: an account already has this email or phone.
      if (err instanceof TeacherApiError && err.status === 409) onSignIn(err.message);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const signInWith = [recordEmail, claim.phone_last4 ? `your phone number ending ${claim.phone_last4}` : ''].filter(Boolean).join(' or ');

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader
        title="Create your account"
        description={`${claim.name}, keep your ${claim.school_name} application and any later ones in one place.`}
      />
      <form onSubmit={submit} className="space-y-4">
        <ErrorNote>{error}</ErrorNote>
        {signInWith && <p className="text-sm text-slate-600 break-words">You will sign in with {signInWith}.</p>}
        {!recordEmail && (
          <label className={labelClass}>
            Email (optional)
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} mt-1`} />
            <span className="block mt-1 text-xs font-normal text-slate-500">
              Without an email, you cannot reset a forgotten password yourself yet.
            </span>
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
        <button type="submit" disabled={busy || !accepted} className={`${buttonClass('primary')} w-full`}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
      <p className="mt-4 pt-4 border-t border-slate-200 text-sm text-center text-slate-600">
        Already have an account?{' '}
        <button type="button" onClick={() => onSignIn('')} className="text-indigo-600 font-semibold hover:underline cursor-pointer">Sign in</button>
      </p>
    </Card>
  );
}

/** Any teacher: a free account and profile, no application link needed. */
function Join({ onSignedIn, onSignIn }: { onSignedIn: () => void; onSignIn: (why: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [website, setWebsite] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accepted) {
      setError('Please tick the box to accept the terms and privacy policy.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await teacherApi<{ account: Me }>('/join', 'POST', { name: name.trim(), email: email.trim(), phone: phone.trim(), password, website, accept_terms: true });
      onSignedIn();
    } catch (err) {
      if (err instanceof TeacherApiError && err.status === 409) onSignIn(err.message);
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader title="Join Edcruiter, free" description="Make your teacher profile, follow schools, get job alerts and join teachers in your subject and city." />
      <form onSubmit={submit} className="space-y-4">
        <ErrorNote>{error}</ErrorNote>
        <label className={labelClass}>
          Full name
          <input required autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <label className={labelClass}>
          Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <label className={labelClass}>
          Mobile number
          <input required type="tel" inputMode="numeric" autoComplete="tel" placeholder="10 digits" value={phone} onChange={(e) => setPhone(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        <PasswordField label="Choose a password" value={password} onChange={setPassword} autoComplete="new-password" />
        <label className="sr-only" aria-hidden="true">
          Leave this empty
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
          <span>
            I accept the{' '}
            <Link href="/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">terms</Link>
            {' '}and{' '}
            <Link href="/privacy" target="_blank" className="text-indigo-600 font-semibold hover:underline">privacy policy</Link>.
          </span>
        </label>
        <button type="submit" disabled={busy || !accepted} className={`${buttonClass('primary')} w-full`}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy ? 'Creating your account…' : 'Create my free account'}
        </button>
        <p className="text-xs text-slate-500">Schools never see your email or phone number unless you apply to them.</p>
      </form>
      <p className="mt-4 pt-4 border-t border-slate-200 text-sm text-center text-slate-600">
        Already have an account?{' '}
        <button type="button" onClick={() => onSignIn('')} className="text-indigo-600 font-semibold hover:underline cursor-pointer">Sign in</button>
      </p>
    </Card>
  );
}
