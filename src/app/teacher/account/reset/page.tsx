'use client';

/** Without a token: ask for a reset link. With one: choose the new password. */

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { inputClass } from '@/components/auth/AuthShell';
import { buttonClass, Card, CardHeader } from '@/components/admin/ui';
import { errorText, teacherApi } from '@/components/teacherAccounts/api';
import { ErrorNote, labelClass, OkNote, PasswordField } from '@/components/teacherAccounts/parts';

export default function TeacherResetPage() {
  return (
    <div className="min-h-screen bg-[#f8fafc] pb-16">
      <div className="max-w-md mx-auto px-4 py-8 sm:py-10 space-y-4">
        <Suspense fallback={null}>
          <Reset />
        </Suspense>
        <p className="text-sm text-center">
          <Link href="/teacher/account" className="text-indigo-600 font-semibold hover:underline">Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}

function Reset() {
  const token = useSearchParams().get('token') || '';
  return token ? <NewPassword token={token} /> : <AskForLink />;
}

function AskForLink() {
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await teacherApi('/forgot', 'POST', { identifier: identifier.trim() });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Forgot your password?" description="We email you a link to choose a new one." />
      <div className="space-y-4">
        <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
          If your account has only a phone number and no email, you cannot reset the password yourself yet.
        </p>
        {done ? (
          <OkNote>If a matching account has an email, a reset link is on its way. Check your spam folder too.</OkNote>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <ErrorNote>{error}</ErrorNote>
            <label className={labelClass}>
              Email or phone number
              <input required autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Send reset link
            </button>
          </form>
        )}
      </div>
    </Card>
  );
}

function NewPassword({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await teacherApi('/reset', 'POST', { token, password });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Choose a new password" />
      {done ? (
        <div className="space-y-4">
          <OkNote>Your password is changed.</OkNote>
          <Link href="/teacher/account" className={`${buttonClass('primary')} w-full`}>Sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <ErrorNote>{error}</ErrorNote>
          <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 8 characters." />
          <PasswordField label="Type it again" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Save new password
          </button>
          {error && (
            <p className="text-sm text-center">
              <Link href="/teacher/account/reset" className="text-indigo-600 font-semibold hover:underline">Get a new link</Link>
            </p>
          )}
        </form>
      )}
    </Card>
  );
}
