'use client';

/** Signed in: applications, profile, email, sign out and delete. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Briefcase, FileText, Loader2, LogOut } from 'lucide-react';
import { Badge, buttonClass, Card, CardHeader, EmptyState, PageHeader, type Tone } from '@/components/admin/ui';
import { errorText, teacherApi, type Application, type Claim, type Me } from './api';
import NetworkCard from '@/components/network/NetworkCard';
import TeacherNav from '@/components/network/TeacherNav';
import PageEditor from './PageEditor';
import ProfileForm from './ProfileForm';
import { ErrorNote, OkNote, PasswordField } from './parts';

const STATUS_TONE: Record<Application['status'], Tone> = {
  'Not started': 'slate',
  'In progress': 'amber',
  'Test completed': 'indigo',
  'Interview booked': 'emerald',
  Closed: 'slate',
};

function dateText(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function SignedIn({ me, claim, onChanged }: { me: Me; claim: Claim | null; onChanged: () => void }) {
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [listError, setListError] = useState('');
  const [opening, setOpening] = useState('');
  const [profile, setProfile] = useState(me.profile);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const loadApplications = useCallback(() => {
    teacherApi<{ applications: Application[] }>('/applications')
      .then((d) => { setApplications(d.applications); setListError(''); })
      .catch((e) => setListError(errorText(e)));
  }, []);
  useEffect(() => { loadApplications(); }, [loadApplications]);

  const open = async (candidateId: string) => {
    setOpening(candidateId);
    setError('');
    try {
      const { url } = await teacherApi<{ url: string }>('/applications/open', 'POST', { candidate_id: candidateId });
      window.location.assign(url);
    } catch (e) {
      setError(errorText(e));
      setOpening('');
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    setError('');
    try {
      await teacherApi('/logout', 'POST');
      onChanged();
    } catch (e) {
      setError(errorText(e));
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="-mx-4 sm:-mx-6 -mt-8 sm:-mt-10"><TeacherNav /></div>
      <PageHeader
        title={`Hello, ${me.name}`}
        description={[me.email, me.phone].filter(Boolean).join(' · ')}
        actions={
          <>
            <Link href="/jobs" className={buttonClass('primary')}><Briefcase className="w-4 h-4" /> Open jobs</Link>
            <button type="button" onClick={() => void signOut()} disabled={signingOut} className={buttonClass('secondary')}><LogOut className="w-4 h-4" /> Sign out</button>
          </>
        }
      />
      <ErrorNote>{error}</ErrorNote>

      {claim && !claim.linked && <AddApplication claim={claim} onAdded={() => { loadApplications(); onChanged(); }} />}

      <Card>
        <CardHeader title="My applications" />
        {listError ? (
          <div className="space-y-3">
            <ErrorNote>{listError}</ErrorNote>
            <button type="button" onClick={loadApplications} className={buttonClass('secondary', 'sm')}>Try again</button>
          </div>
        ) : !applications ? (
          <div className="h-16 rounded-xl bg-slate-100 animate-pulse" aria-label="Loading your applications" />
        ) : applications.length === 0 ? (
          <EmptyState
            Icon={FileText}
            title="No applications yet"
            description="Applications you add, or send while signed in, appear here."
            action={<Link href="/jobs" className={buttonClass('secondary')}>See open jobs</Link>}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {applications.map((a) => (
              <li key={a.candidate_id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 break-words">{a.post}</p>
                  <p className="text-sm text-slate-500 break-words">{a.school_name} · Applied {dateText(a.applied_on)}</p>
                </div>
                <div className="flex items-center gap-3">
                  {a.offer_token && (
                    <Link href={`/offer/${a.offer_token}`} className={buttonClass('primary', 'sm')}>Answer your offer</Link>
                  )}
                  <Badge tone={STATUS_TONE[a.status] ?? 'slate'}>{a.status}</Badge>
                  {a.status !== 'Closed' && (
                    <button type="button" onClick={() => void open(a.candidate_id)} disabled={!!opening} className={buttonClass('secondary', 'sm')}>
                      {opening === a.candidate_id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {a.status === 'Not started' || a.status === 'In progress' ? 'Continue' : 'Open'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <EmailCard me={me} />
      <ProfileForm profile={profile} onSaved={setProfile} />
      <PageEditor />
      <NetworkCard />
      <DeleteAccount onDeleted={onChanged} />
    </div>
  );
}

function AddApplication({ claim, onAdded }: { claim: Claim; onAdded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const { linked } = await teacherApi<{ linked: boolean }>('/link', 'POST');
      if (linked) onAdded();
      else setError('This application could not be added. It may already be in another account.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-indigo-300">
      <CardHeader
        title="Add this application to my account"
        description={`${claim.school_name}, in the name of ${claim.name}. Add it only if it is yours.`}
      />
      <div className="space-y-3">
        <ErrorNote>{error}</ErrorNote>
        <button type="button" onClick={() => void add()} disabled={busy} className={buttonClass('primary')}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Add application
        </button>
      </div>
    </Card>
  );
}

function EmailCard({ me }: { me: Me }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  if (me.email && me.email_verified) return null;
  if (!me.email) {
    return (
      <Card>
        <CardHeader title="No email on this account" description="You sign in with your phone number. You cannot reset a forgotten password yourself yet, so keep it somewhere safe." />
      </Card>
    );
  }

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const d = await teacherApi<{ sent: boolean }>('/verify-email', 'POST');
      if (d.sent) setSent(true);
      else setError('The email could not be sent just now. Please try again later.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Confirm your email" description={`Confirming ${me.email} also adds other applications that carry this email.`} />
      <div className="space-y-3">
        <ErrorNote>{error}</ErrorNote>
        {sent ? (
          <OkNote>Email sent. Open the link in it on this device, while signed in. Check your spam folder too.</OkNote>
        ) : (
          <button type="button" onClick={() => void send()} disabled={busy} className={buttonClass('secondary')}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Send confirmation email
          </button>
        )}
      </div>
    </Card>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await teacherApi('', 'DELETE', { password });
      onDeleted();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Delete account"
        description="Removes your account and profile for good. Applications you already sent stay with those schools."
      />
      {!asking ? (
        <button type="button" onClick={() => setAsking(true)} className={buttonClass('secondary')}>Delete my account</button>
      ) : (
        <form onSubmit={remove} className="space-y-3 max-w-sm">
          <ErrorNote>{error}</ErrorNote>
          <PasswordField label="Type your password to confirm" value={password} onChange={setPassword} autoComplete="current-password" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !password} className={buttonClass('danger')}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Delete for good
            </button>
            <button type="button" onClick={() => { setAsking(false); setPassword(''); setError(''); }} className={buttonClass('ghost')}>Keep my account</button>
          </div>
        </form>
      )}
    </Card>
  );
}
