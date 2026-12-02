'use client';

/** One fair, as a teacher sees it: join, look through the schools, apply and book interviews. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { inputClass } from '@/components/auth/AuthShell';
import PayOnline from '@/components/admin/callSpend/PayOnline';
import { Badge, buttonClass, Card, CardHeader, PageHeader } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import UpiPay, { type PayTo } from '@/components/fairs/UpiPay';
import { errorText, teacherApi, type Me } from '@/components/teacherAccounts/api';
import { ErrorNote, labelClass, OkNote, PasswordField } from '@/components/teacherAccounts/parts';
import ProfileForm from '@/components/teacherAccounts/ProfileForm';
import { formatInr } from '@/lib/callBilling';
import { fairDates, indiaDateTime } from '@/lib/fairs/rules';
import type { PayState, Vacancy } from '@/lib/fairs/types';

interface PublicBooth {
  id: string; school_name: string; featured: boolean; headline: string; about: string; benefits: string; location: string; video_url: string;
  vacancies: Vacancy[]; slots: { starts_at: string; minutes: number }[];
}

interface View {
  fair: { slug: string; name: string; city: string; about: string; starts_on: string; ends_on: string; day_start: string; day_end: string; status: string; pass_price_inr: number; pass_includes: string };
  taking_applications: boolean;
  booths: PublicBooth[];
  me: null | {
    registered: boolean; pass: PayState;
    applications: { booth_id: string; vacancy_id: string }[];
    interviews: { id: string; booth_id: string; starts_at: string; school_name: string; room_link: string }[];
  };
  account: Me | null;
  pay_to: PayTo | null;
  online: { test: boolean } | null;
}

type Act = (body: Record<string, unknown>, done: string) => Promise<void>;

const salary = (v: Vacancy) =>
  v.salary_min && v.salary_max ? `${formatInr(v.salary_min)} to ${formatInr(v.salary_max)} a month`
    : v.salary_min ? `From ${formatInr(v.salary_min)} a month`
      : v.salary_max ? `Up to ${formatInr(v.salary_max)} a month` : '';

export default function FairPage() {
  const slug = String(useParams().slug ?? '');
  const url = `/api/fairs/public?slug=${encodeURIComponent(slug)}`;
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    try {
      setView(await fairApi<View>(url));
    } catch (e) {
      setError(errorText(e));
    }
  }, [url]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const act: Act = async (body, done) => {
    setError('');
    setSaved('');
    try {
      await fairApi(url, 'POST', body);
      setSaved(done);
    } catch (e) {
      setError(errorText(e));
    }
    // Read again either way: a slot someone else took should disappear.
    await load();
  };

  if (!view) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-4">
        <ErrorNote>{error}</ErrorNote>
        {error ? <Link href="/fairs" className={buttonClass('secondary')}>See open fairs</Link> : <div className="h-64 rounded-2xl bg-slate-100 animate-pulse" aria-label="Loading the fair" />}
      </div>
    );
  }

  const { fair, me, account } = view;
  const q = search.trim().toLowerCase();
  const booths = view.booths.filter((b) => !q || [b.school_name, b.location, ...b.vacancies.flatMap((v) => [v.title, v.subject, v.grades])].join(' ').toLowerCase().includes(q));

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-5">
      <PageHeader title={fair.name} description={`${fairDates(fair)}, ${fair.day_start} to ${fair.day_end}${fair.city ? `, ${fair.city}` : ''}`} />
      {fair.about && <p className="text-sm text-slate-600 whitespace-pre-line">{fair.about}</p>}
      <p className="text-sm font-semibold text-slate-800">Free for teachers. No school may ask you for money to get a job.</p>
      {!view.taking_applications && <ErrorNote>This fair is not taking applications.</ErrorNote>}

      {view.taking_applications && !account && <Join url={url} onDone={load} />}

      {view.taking_applications && account && !me?.registered && <Register act={act} />}

      {me?.registered && account && (
        <>
          <details open={!account.profile.subjects.length || !account.profile.location}>
            <summary className="cursor-pointer text-sm font-semibold text-indigo-700">
              {account.profile.subjects.length && account.profile.location ? 'Edit your profile' : 'Add your subjects and location before you apply'}
            </summary>
            <div className="mt-3"><ProfileForm profile={account.profile} onSaved={() => void load()} /></div>
          </details>
          {me.interviews.length > 0 && (
            <Card>
              <CardHeader title="Your interviews" description="India time." />
              <ul className="divide-y divide-slate-100">
                {me.interviews.map((i) => (
                  <li key={i.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                    <span className="flex-1 min-w-48"><strong>{i.school_name}</strong> · {indiaDateTime(i.starts_at)}</span>
                    <a href={i.room_link} target="_blank" rel="noreferrer" className={buttonClass('primary', 'sm')}>Join room</a>
                    <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void act({ action: 'cancel', booking_id: i.id }, 'Interview cancelled.')}>Cancel</button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {fair.pass_price_inr > 0 && view.taking_applications && <Pass view={view} act={act} reload={load} />}
        </>
      )}

      <div aria-live="polite" className="space-y-2">
        <ErrorNote>{error}</ErrorNote>
        <OkNote>{saved}</OkNote>
      </div>

      <h2 className="text-lg font-bold text-slate-900">Schools ({view.booths.length})</h2>
      {view.booths.length > 3 && (
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by school, subject, class or area" aria-label="Search schools" className={inputClass} />
      )}
      {view.booths.length === 0 && <p className="text-sm text-slate-500">Schools will appear here soon.</p>}
      {booths.map((b) => <BoothCard key={b.id} booth={b} view={view} act={act} />)}
    </div>
  );
}

function Join({ url, onDone }: { url: string; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'create' | 'signin'>('create');
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', identifier: '' });
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'create') await fairApi(url, 'POST', { action: 'signup', ...form, accept_terms: accept });
      else await teacherApi('/login', 'POST', { identifier: form.identifier.trim(), password: form.password });
      await onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (name: 'name' | 'email' | 'phone' | 'identifier', title: string, type: string, auto: string) => (
    <label className={labelClass}>
      {title}
      <input required type={type} autoComplete={auto} value={form[name]} onChange={(e) => set({ [name]: e.target.value })} className={`${inputClass} mt-1`} />
    </label>
  );

  return (
    <Card>
      <CardHeader title={mode === 'create' ? 'Join the fair' : 'Sign in'} description={mode === 'create' ? 'Make your free teacher account.' : 'Use your teacher account.'} />
      <form onSubmit={submit} className="space-y-4">
        <ErrorNote>{error}</ErrorNote>
        {mode === 'create' ? (
          <>
            {field('name', 'Your name', 'text', 'name')}
            {field('email', 'Email', 'email', 'email')}
            {field('phone', 'Mobile number', 'tel', 'tel')}
          </>
        ) : field('identifier', 'Email or phone number', 'text', 'username')}
        <PasswordField label="Password" value={form.password} onChange={(password) => set({ password })} autoComplete={mode === 'create' ? 'new-password' : 'current-password'} />
        {mode === 'create' && (
          <label className="flex items-start gap-2.5 text-sm text-slate-600">
            <input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
            <span>I accept the <Link href="/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">terms</Link> and the <Link href="/privacy" target="_blank" className="text-indigo-600 font-semibold hover:underline">privacy policy</Link>.</span>
          </label>
        )}
        <button type="submit" disabled={busy} className={`${buttonClass('primary')} w-full`}>{busy ? 'Please wait…' : mode === 'create' ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="mt-4 pt-4 border-t border-slate-200 text-sm text-center">
        <button type="button" onClick={() => { setError(''); setMode(mode === 'create' ? 'signin' : 'create'); }} className="text-indigo-600 font-semibold hover:underline cursor-pointer">
          {mode === 'create' ? 'I already have an account' : 'Create a new account'}
        </button>
      </p>
    </Card>
  );
}

function Register({ act }: { act: Act }) {
  const [consent, setConsent] = useState(false);
  // Which ad or shared link brought them here.
  const source = () => {
    const p = new URLSearchParams(window.location.search);
    return p.get('src') || p.get('utm_source') || '';
  };
  return (
    <Card className="space-y-3">
      <CardHeader title="Get your free fair pass" />
      <label className="flex items-start gap-2.5 text-sm text-slate-600">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
        <span>When I apply to a school at this fair, that school may see my name, email, mobile number and profile, including where I work now and the salary I expect.</span>
      </label>
      <button type="button" disabled={!consent} className={buttonClass('primary')} onClick={() => void act({ action: 'register', consent, source: source() }, 'You are registered.')}>Register</button>
    </Card>
  );
}

function Pass({ view, act, reload }: { view: View; act: Act; reload: () => Promise<void> }) {
  const { fair, me } = view;
  return (
    <Card className="space-y-3">
      <CardHeader title={`Career pass, ${formatInr(fair.pass_price_inr)} (optional)`} description={fair.pass_includes} />
      <p className="text-sm text-slate-600">You do not need it to apply, and it does not change who schools see or hire.</p>
      {me?.pass === 'paid' && <OkNote>You have the career pass.</OkNote>}
      {me?.pass === 'claimed' && <OkNote>We are checking your payment.</OkNote>}
      {me?.pass === 'unpaid' && (
        <>
          {view.online && <PayOnline endpoint="/api/fairs/public/pay" order={{ slug: fair.slug }} amountInr={fair.pass_price_inr} test={view.online.test} onPaid={reload} />}
          {view.pay_to && <UpiPay payTo={view.pay_to} amountInr={fair.pass_price_inr} onSend={(utr) => act({ action: 'claim_pass', utr }, 'Thank you. We will check your payment.')} />}
          {!view.online && !view.pay_to && <p className="text-sm text-slate-500">Payment is not open yet.</p>}
        </>
      )}
    </Card>
  );
}

function BoothCard({ booth, view, act }: { booth: PublicBooth; view: View; act: Act }) {
  const { me } = view;
  const canAct = view.taking_applications && !!me?.registered;
  const applied = (id: string) => !!me?.applications.some((a) => a.booth_id === booth.id && a.vacancy_id === id);
  const appliedHere = !!me?.applications.some((a) => a.booth_id === booth.id);
  const interview = me?.interviews.find((i) => i.booth_id === booth.id);

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-bold text-slate-900">{booth.school_name}</h3>
          {booth.featured && <Badge tone="indigo">Featured</Badge>}
        </div>
        {booth.location && <p className="text-sm text-slate-500">{booth.location}</p>}
        {booth.headline && <p className="text-sm font-medium text-slate-800">{booth.headline}</p>}
      </div>
      {(booth.about || booth.benefits || booth.video_url) && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-indigo-700">About the school</summary>
          <div className="mt-2 space-y-2 text-sm text-slate-600 break-words">
            {booth.about && <p className="whitespace-pre-line">{booth.about}</p>}
            {booth.benefits && <p className="whitespace-pre-line"><strong>What teachers get: </strong>{booth.benefits}</p>}
            {booth.video_url && <p><a href={booth.video_url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">Watch the school&apos;s video</a></p>}
          </div>
        </details>
      )}
      <ul className="divide-y divide-slate-100">
        {booth.vacancies.map((v) => (
          <li key={v.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1 min-w-48">
              <strong className="block text-slate-900">{v.title}</strong>
              <span className="text-slate-500">{[v.subject, v.grades, salary(v), `${v.openings} opening${v.openings > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</span>
            </span>
            {applied(v.id) ? <Badge tone="emerald">Applied</Badge> : canAct && (
              <button type="button" className={buttonClass('primary', 'sm')} onClick={() => void act({ action: 'apply', booth_id: booth.id, vacancy_id: v.id }, `Applied to ${booth.school_name}.`)}>Apply</button>
            )}
          </li>
        ))}
      </ul>
      {canAct && appliedHere && !interview && booth.slots.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-slate-900">Book an interview (India time)</p>
          <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
            {booth.slots.map((s) => (
              <button key={s.starts_at} type="button" className={buttonClass('secondary', 'sm')} onClick={() => void act({ action: 'book', booth_id: booth.id, starts_at: s.starts_at }, `Interview booked with ${booth.school_name}.`)}>
                {indiaDateTime(s.starts_at)}
              </button>
            ))}
          </div>
        </div>
      )}
      {interview && <p className="text-sm text-indigo-800">Your interview: {indiaDateTime(interview.starts_at)}</p>}
    </Card>
  );
}
