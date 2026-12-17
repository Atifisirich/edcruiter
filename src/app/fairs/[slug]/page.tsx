'use client';

/** One fair, as a teacher sees it: join, look through the schools, apply and book interviews. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { inputClass } from '@/components/auth/AuthShell';
import PayOnline from '@/components/admin/callSpend/PayOnline';
import { Badge, buttonClass, Card, CardHeader, PageHeader } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import CareerTools from '@/components/fairs/CareerTools';
import ReportButton from '@/components/fairs/ReportButton';
import UpiPay, { type PayTo } from '@/components/fairs/UpiPay';
import { errorText, teacherApi, type Me } from '@/components/teacherAccounts/api';
import { ErrorNote, labelClass, OkNote, PasswordField } from '@/components/teacherAccounts/parts';
import ProfileForm from '@/components/teacherAccounts/ProfileForm';
import QrPass from '@/components/fairs/QrPass';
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
  live: boolean;
  talks: { id: string; title: string; starts_at: string; minutes: number; by: string; link: string }[];
  sponsors: { id: string; name: string; tier: string; link: string; logo_url: string }[];
  booths: PublicBooth[];
  me: null | {
    registered: boolean; blocked: boolean; open_to_invites: boolean; whatsapp_ok: boolean; pass: PayState;
    applications: { booth_id: string; vacancy_id: string }[];
    invites: { booth_id: string; vacancy_id: string; vacancy_title: string; message: string; school_name: string }[];
    interviews: { id: string; booth_id: string; starts_at: string; school_name: string; room_link: string }[];
  };
  account: Me | null;
  pay_to: PayTo | null;
  online: { test: boolean } | null;
}

type Act = (body: Record<string, unknown>, done: string) => Promise<void>;

interface Live {
  desks: { booth_id: string; desk_open: boolean; online: boolean; waiting: number }[];
  queues: { booth_id: string; status: 'waiting' | 'called'; ahead: number; ticket: number | null; room_link: string }[];
  messages: { booth_id: string; from: 'school' | 'teacher'; text: string; at: string }[];
}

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
  const [live, setLive] = useState<Live | null>(null);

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

  const inFair = !!view?.live && !!view.me?.registered && !view.me.blocked;
  const loadLive = useCallback(async () => {
    try {
      setLive(await fairApi<Live>(`${url}&part=live`));
    } catch {
      // The page still works without the live parts.
    }
  }, [url]);
  // Fair day: desks, queues and messages move, so read them every 10 seconds.
  useEffect(() => {
    if (!inFair) return;
    const first = window.setTimeout(() => void loadLive(), 0);
    const every = window.setInterval(() => void loadLive(), 10_000);
    return () => { window.clearTimeout(first); window.clearInterval(every); };
  }, [inFair, loadLive]);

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
    if (inFair) await loadLive();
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
      {me?.blocked && <ErrorNote>Your place at this fair was removed. Contact Edcruiter if you think this is a mistake.</ErrorNote>}

      {live?.queues.filter((q) => q.status === 'called').map((q) => (
        <Card key={q.booth_id} className="border-emerald-400 bg-emerald-50 space-y-2">
          <p className="font-semibold text-emerald-900">It is your turn with {view.booths.find((b) => b.id === q.booth_id)?.school_name}.</p>
          <a href={q.room_link} target="_blank" rel="noreferrer" className={buttonClass('primary')}>Join the interview room</a>
        </Card>
      ))}

      {me?.registered && !me.blocked && account && (
        <>
          <details open={!account.profile.subjects.length || !account.profile.location}>
            <summary className="cursor-pointer text-sm font-semibold text-indigo-700">
              {account.profile.subjects.length && account.profile.location ? 'Edit your profile' : 'Add your subjects and location before you apply'}
            </summary>
            <div className="mt-3"><ProfileForm profile={account.profile} onSaved={() => void load()} /></div>
          </details>
          <QrPass url={url} />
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
          {me.invites.length > 0 && (
            <Card>
              <CardHeader title="Schools that invited you" description="Applying is up to you." />
              <ul className="divide-y divide-slate-100">
                {me.invites.map((i) => {
                  const done = me.applications.some((a) => a.booth_id === i.booth_id && a.vacancy_id === i.vacancy_id);
                  return (
                    <li key={i.booth_id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                      <span className="flex-1 min-w-48 break-words"><strong>{i.school_name}</strong> · {i.vacancy_title}{i.message && <span className="block text-slate-600">“{i.message}”</span>}</span>
                      {done ? <Badge tone="emerald">Applied</Badge> : view.taking_applications && (
                        <button type="button" className={buttonClass('primary', 'sm')} onClick={() => void act({ action: 'apply', booth_id: i.booth_id, vacancy_id: i.vacancy_id }, `Applied to ${i.school_name}.`)}>Apply</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
          <Prefs view={view} act={act} />
          {fair.pass_price_inr > 0 && me.pass !== 'paid' && view.taking_applications && <Pass view={view} act={act} reload={load} />}
          {me.pass === 'paid' && <CareerTools slug={fair.slug} />}
        </>
      )}

      {view.talks.length > 0 && (
        <Card>
          <CardHeader title="Live talks" description={me?.registered ? 'India time.' : 'India time. Register to get the links.'} />
          <ul className="divide-y divide-slate-100">
            {view.talks.map((t) => (
              <li key={t.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                <span className="flex-1 min-w-48 break-words"><strong>{t.title}</strong> · {t.by} · {indiaDateTime(t.starts_at)}, {t.minutes} minutes</span>
                {t.link && <a href={t.link} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>Join talk</a>}
              </li>
            ))}
          </ul>
        </Card>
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
      {booths.map((b) => <BoothCard key={b.id} booth={b} view={view} act={act} live={inFair ? live : null} />)}

      {view.sponsors.length > 0 && (
        <section className="pt-4 border-t border-slate-200 space-y-3">
          <h2 className="text-sm font-semibold text-slate-500">Supported by</h2>
          <div className="flex flex-wrap items-center gap-6">
            {view.sponsors.map((x) => {
              const inner = x.logo_url
                // eslint-disable-next-line @next/next/no-img-element -- sponsor logos are outside links
                ? <img src={x.logo_url} alt={x.name} className="h-10 max-w-40 object-contain" />
                : <span className="font-semibold text-slate-700">{x.name}</span>;
              return x.link ? <a key={x.id} href={x.link} target="_blank" rel="noreferrer sponsored" title={x.tier ? `${x.name}, ${x.tier}` : x.name}>{inner}</a> : <span key={x.id}>{inner}</span>;
            })}
          </div>
        </section>
      )}
      <p className="text-xs text-slate-500"><Link href="/fairs/terms" className="hover:underline">Fair terms, privacy and refunds</Link></p>
    </div>
  );
}

function Prefs({ view, act }: { view: View; act: Act }) {
  const me = view.me!;
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold text-indigo-700">Your choices for this fair</summary>
      <div className="mt-3 space-y-2">
        <label className="flex items-start gap-2.5 text-sm text-slate-600">
          <input type="checkbox" checked={me.open_to_invites} onChange={(e) => void act({ action: 'prefs', open_to_invites: e.target.checked }, 'Saved.')} className="mt-0.5 w-4 h-4 accent-indigo-600" />
          <span>Let schools at this fair find my profile and invite me to apply. They see my first name and profile, not my contact details.</span>
        </label>
        <label className="flex items-start gap-2.5 text-sm text-slate-600">
          <input type="checkbox" checked={me.whatsapp_ok} onChange={(e) => void act({ action: 'prefs', whatsapp_ok: e.target.checked }, 'Saved.')} className="mt-0.5 w-4 h-4 accent-indigo-600" />
          <span>Send my interview reminders on WhatsApp too.</span>
        </label>
      </div>
    </details>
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
            <span>I accept the <Link href="/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">terms</Link>, the <Link href="/fairs/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">fair terms</Link> and the <Link href="/privacy" target="_blank" className="text-indigo-600 font-semibold hover:underline">privacy policy</Link>.</span>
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
  const [findable, setFindable] = useState(true);
  const [whatsapp, setWhatsapp] = useState(true);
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
        <span>When I apply to a school at this fair, that school may see my name, email, mobile number and profile, including where I work now and the salary I expect. I agree to the <Link href="/fairs/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">fair terms</Link>.</span>
      </label>
      <label className="flex items-start gap-2.5 text-sm text-slate-600">
        <input type="checkbox" checked={findable} onChange={(e) => setFindable(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
        <span>Schools may find my profile and invite me to apply (optional). They see my first name and profile, not my contact details.</span>
      </label>
      <label className="flex items-start gap-2.5 text-sm text-slate-600">
        <input type="checkbox" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
        <span>Send my interview reminders on WhatsApp (optional).</span>
      </label>
      <button type="button" disabled={!consent} className={buttonClass('primary')} onClick={() => void act({ action: 'register', consent, open_to_invites: findable, whatsapp_ok: whatsapp, source: source() }, 'You are registered.')}>Register</button>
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

function BoothCard({ booth, view, act, live }: { booth: PublicBooth; view: View; act: Act; live: Live | null }) {
  const { me } = view;
  const canAct = view.taking_applications && !!me?.registered && !me.blocked;
  const desk = live?.desks.find((d) => d.booth_id === booth.id);
  const myQueue = live?.queues.find((q) => q.booth_id === booth.id);
  const chat = live?.messages.filter((m) => m.booth_id === booth.id) ?? [];
  const applied = (id: string) => !!me?.applications.some((a) => a.booth_id === booth.id && a.vacancy_id === id);
  const appliedHere = !!me?.applications.some((a) => a.booth_id === booth.id);
  const interview = me?.interviews.find((i) => i.booth_id === booth.id);

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-bold text-slate-900">{booth.school_name}</h3>
          {booth.featured && <Badge tone="indigo">Featured</Badge>}
          {desk?.desk_open && <Badge tone="emerald">At the desk now{desk.waiting ? ` · ${desk.waiting} waiting` : ''}</Badge>}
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
              <strong className="block text-slate-900">{v.title}{v.featured && <> <Badge tone="indigo">Featured</Badge></>}</strong>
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
      {live && appliedHere && (
        <div className="space-y-2 pt-3 border-t border-slate-200">
          {desk?.desk_open && !myQueue && (
            <button type="button" className={buttonClass('primary', 'sm')} onClick={() => void act({ action: 'queue', booth_id: booth.id }, 'You are in the queue. Keep this page open.')}>Join the queue to talk now</button>
          )}
          {myQueue?.status === 'waiting' && (
            <p className="text-sm text-slate-700">
              You are in the queue{myQueue.ticket ? ` as number ${myQueue.ticket}` : ''}{myQueue.ahead ? `, ${myQueue.ahead} ahead of you` : ', next'}. Keep this page open.{' '}
              <button type="button" className="font-semibold text-indigo-600 hover:underline" onClick={() => void act({ action: 'leave_queue', booth_id: booth.id }, 'You left the queue.')}>Leave</button>
            </p>
          )}
          <Chat messages={chat} onSend={(text) => act({ action: 'message', booth_id: booth.id, text }, '')} />
        </div>
      )}
      {me?.registered && !me.blocked && <ReportButton label="Report this school" onReport={(reason) => act({ action: 'report', booth_id: booth.id, reason }, 'Thank you. Edcruiter will look at your report.')} />}
    </Card>
  );
}

function Chat({ messages, onSend }: { messages: Live['messages']; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  return (
    <details open={messages.length > 0}>
      <summary className="cursor-pointer text-sm font-semibold text-indigo-700">Message the school{messages.length ? ` (${messages.length})` : ''}</summary>
      <ul className="mt-2 max-h-56 overflow-y-auto space-y-1 text-sm">
        {messages.map((m, i) => (
          <li key={i} className={`p-2 rounded-lg break-words ${m.from === 'teacher' ? 'bg-indigo-50 ml-8' : 'bg-slate-100 mr-8'}`}>{m.text}</li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); await onSend(text); setText(''); }}>
        <input required maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" className={inputClass} />
        <button type="submit" className={buttonClass('secondary', 'sm')}>Send</button>
      </form>
    </details>
  );
}
