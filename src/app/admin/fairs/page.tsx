'use client';

/** A school's fairs: take a booth, pay, build the booth page and go through the applicants. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAdmin } from '@/components/admin/adminContext';
import PayOnline from '@/components/admin/callSpend/PayOnline';
import { Badge, buttonClass, Card, CardHeader, inputClass, PageHeader, selectClass } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import ReportButton from '@/components/fairs/ReportButton';
import SchoolFairDashboard from '@/components/fairs/SchoolFairDashboard';
import TalksEditor from '@/components/fairs/TalksEditor';
import type { Tally } from '@/lib/fairs/report';
import UpiPay, { type PayTo } from '@/components/fairs/UpiPay';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { formatInr } from '@/lib/callBilling';
import { type BoothLimits, earlyBirdOn, fairDates, indiaDateTime, priceBooth } from '@/lib/fairs/rules';
import type { Booth, ChosenAddon, Decision, Fair, InterviewWindow, PayState, Talk, Vacancy } from '@/lib/fairs/types';
import type { TeacherProfile } from '@/lib/teacherAccounts/types';

interface FairRow { id: string; slug: string; name: string; city: string; starts_on: string; ends_on: string; payment: PayState | null }

interface Applicant {
  id: string; vacancy_title: string; decision: Decision; note: string; name: string; email: string | null; phone: string | null;
  checked_in: boolean; interviewed_at: string | null; candidate_id: string | null;
  profile: Omit<TeacherProfile, 'teacher_id' | 'updated_at'> | null;
  interviews: { starts_at: string; room_link: string }[];
  badge: string | null;
}

interface View {
  fair: Fair; booth: Booth | null; applicants: Applicant[]; stats: Tally; selling: boolean; contacts_visible: boolean;
  pay_to: PayTo | null; online: { test: boolean } | null; can_pay: boolean;
  limits: BoothLimits | null; early_bird: boolean; live: boolean; invites_used: number;
}

const DECISIONS: { value: Decision; label: string }[] = [
  { value: 'new', label: 'Not decided' }, { value: 'shortlisted', label: 'Shortlist' }, { value: 'maybe', label: 'Maybe' }, { value: 'not_selected', label: 'Not selected' },
];

export default function SchoolFairsPage() {
  const { schoolId } = useAdmin();
  const [fairs, setFairs] = useState<FairRow[] | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const url = `/api/fairs/school?school_id=${schoolId}`;

  const open = useCallback(async (id: string) => {
    try {
      setView(await fairApi<View>(`/api/fairs/school?school_id=${schoolId}&id=${encodeURIComponent(id)}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId]);

  useEffect(() => {
    let cancelled = false;
    fairApi<{ fairs: FairRow[] }>(`/api/fairs/school?school_id=${schoolId}`)
      .then((d) => {
        if (cancelled) return;
        setFairs(d.fairs);
        if (d.fairs[0]) void open(d.fairs[0].id);
      })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [schoolId, open]);

  const send = async (method: 'POST' | 'PUT' | 'PATCH', body: Record<string, unknown>, done: string) => {
    if (!view) return;
    setError('');
    setSaved('');
    try {
      await fairApi(url, method, { id: view.fair.id, ...body });
      await open(view.fair.id);
      setSaved(done);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader title="Hiring fairs" description="Online recruitment fairs where teachers apply to your school and book interviews." />
      {fairs && fairs.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {fairs.map((f) => (
            <button key={f.id} type="button" onClick={() => { setSaved(''); setError(''); void open(f.id); }} aria-pressed={view?.fair.id === f.id} className={buttonClass(view?.fair.id === f.id ? 'primary' : 'secondary', 'sm')}>
              {f.name}
            </button>
          ))}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <OkNote>{saved}</OkNote>
      {fairs?.length === 0 && <Card><p className="text-sm text-slate-600">There is no fair open for schools right now.</p></Card>}

      {view && (
        <>
          <Ticket view={view} schoolId={schoolId} send={send} reload={() => open(view.fair.id)} />
          {view.booth?.payment === 'paid' && (
            <SchoolFairDashboard
              stats={view.stats} url={url} fairId={view.fair.id} contactsVisible={view.contacts_visible} live={view.live}
              reload={() => open(view.fair.id)}
            />
          )}
          {view.booth?.payment === 'paid' && view.live && <LiveDesk view={view} schoolId={schoolId} />}
          {view.booth && view.limits && (
            <BoothEditor
              key={`${view.booth.id}-${view.booth.package.id}-${view.booth.addons.map((a) => a.id + a.qty).join('.')}-${view.booth.vacancies.map((v) => v.id).join('.')}`}
              fair={view.fair} booth={view.booth} limits={view.limits} onSave={(body) => send('PUT', body, 'Booth page saved.')}
            />
          )}
          {view.booth?.payment === 'paid' && view.limits && view.limits.invites > 0 && <FindTeachers view={view} schoolId={schoolId} send={send} />}
          {view.booth?.payment === 'paid' && <Applicants view={view} send={send} />}
        </>
      )}
    </>
  );
}

type Send = (method: 'POST' | 'PUT' | 'PATCH', body: Record<string, unknown>, done: string) => Promise<void>;

function Ticket({ view, schoolId, send, reload }: { view: View; schoolId: string; send: Send; reload: () => Promise<void> }) {
  const { fair, booth } = view;
  const canChoose = view.selling && view.can_pay && (!booth || booth.payment === 'unpaid');
  const [packageId, setPackageId] = useState(booth?.package.id ?? fair.packages[0]?.id ?? '');
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries((booth?.addons ?? []).map((a) => [a.id, a.qty])));
  const [coupon, setCoupon] = useState(booth?.coupon_code ?? '');
  const pack = fair.packages.find((p) => p.id === packageId);
  const chosenAddons: ChosenAddon[] = fair.addons.filter((a) => (qty[a.id] ?? 0) > 0).map((a) => ({ ...a, qty: qty[a.id] }));
  // The price before any code. The server works out the code and GST.
  const preview = pack ? priceBooth(fair, pack, chosenAddons, null, new Date()) : null;
  const changed = !booth || booth.package.id !== packageId || booth.coupon_code !== coupon.trim().toUpperCase()
    || JSON.stringify(booth.addons.map((a) => [a.id, a.qty])) !== JSON.stringify(chosenAddons.map((a) => [a.id, a.qty]));

  return (
    <Card>
      <CardHeader
        title={fair.name}
        description={`${fairDates(fair)}, ${fair.day_start} to ${fair.day_end}${fair.city ? `, ${fair.city}` : ''}`}
        action={booth && (
          <Badge tone={booth.payment === 'paid' ? 'emerald' : booth.payment === 'claimed' ? 'amber' : 'slate'}>
            {booth.payment === 'paid' ? `${booth.package.name}: paid` : booth.payment === 'claimed' ? 'We are checking your payment' : 'Not paid yet'}
          </Badge>
        )}
      />
      {booth?.hidden && <ErrorNote>Edcruiter has hidden your booth from the fair page. Contact us to find out why.</ErrorNote>}
      {booth?.payment_note && booth.payment === 'unpaid' && <ErrorNote>{booth.payment_note}</ErrorNote>}
      {canChoose && (
        <div className="space-y-4">
          {view.early_bird && earlyBirdOn(fair, new Date()) && (
            <p className="text-sm font-semibold text-emerald-700">Early-bird price: {fair.early_bird_percent}% off until {fairDates({ starts_on: fair.early_bird_until, ends_on: fair.early_bird_until })}.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {fair.packages.map((p) => (
              <button
                key={p.id} type="button" onClick={() => setPackageId(p.id)} aria-pressed={packageId === p.id}
                className={`p-4 rounded-xl border text-left flex flex-col gap-2 ${packageId === p.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'}`}
              >
                <span className="font-semibold text-slate-900">{p.name}</span>
                <span className="text-2xl font-bold text-slate-900">{formatInr(p.price_inr)}</span>
                <span className="text-sm text-slate-500">
                  {p.max_vacancies} vacancies, {p.rooms} interview room{p.rooms > 1 ? 's' : ''}
                  {p.invites > 0 ? `, search and invite ${p.invites} teachers` : ''}{p.talks > 0 ? `, ${p.talks} live talk${p.talks > 1 ? 's' : ''}` : ''}
                  {p.featured ? ', listed first' : ''}. {p.includes}
                </span>
              </button>
            ))}
          </div>
          {fair.addons.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-slate-900">Add-ons</legend>
              {fair.addons.map((a) => (
                <label key={a.id} className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
                  <input
                    type="number" min={0} max={a.max_qty} value={qty[a.id] ?? 0} aria-label={`How many: ${a.name}`}
                    onChange={(e) => setQty({ ...qty, [a.id]: Math.max(0, Math.min(a.max_qty, Number(e.target.value) || 0)) })}
                    className={`${inputClass} w-20`}
                  />
                  <span>{a.name}, {formatInr(a.price_inr)} each</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className={labelClass}>Discount code<input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} className={`${inputClass} mt-1 w-48`} /></label>
            {preview && (
              <p className="text-sm text-slate-700">
                {preview.early_bird_inr > 0 ? <><s>{formatInr(preview.list_inr)}</s> </> : null}
                <strong>{formatInr(preview.price_inr)}</strong> before GST{coupon && ', before your code'}
              </p>
            )}
            <button type="button" disabled={!pack || !changed} className={buttonClass('primary', 'sm')} onClick={() => void send('POST', { action: 'ticket', package_id: packageId, addons: qty, coupon }, 'Booth chosen.')}>
              {booth ? 'Update my booth' : 'Choose this booth'}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            By choosing a booth you accept the <Link href="/fairs/terms" target="_blank" className="text-indigo-600 font-semibold hover:underline">fair terms and refund rules</Link>.
          </p>
        </div>
      )}
      {booth && booth.payment === 'unpaid' && view.can_pay && (
        <div className="mt-4 pt-4 border-t border-slate-200 space-y-4">
          <p className="text-sm text-slate-700 break-words">
            {booth.package.name}{booth.addons.length > 0 && ` + ${booth.addons.map((a) => `${a.qty} × ${a.name}`).join(', ')}`}
            {booth.discount_inr > 0 && <> · {formatInr(booth.discount_inr)} off{booth.coupon_code && ` with ${booth.coupon_code}`}</>}
            : <strong>{formatInr(booth.total_inr)}</strong>{booth.gst_inr > 0 && ` including ${formatInr(booth.gst_inr)} GST`}
          </p>
          {changed && <p className="text-sm text-amber-800">Press “Update my booth” to pay for what you picked above.</p>}
          {view.online && booth.total_inr > 0 && (
            <PayOnline endpoint={`/api/fairs/school/pay?school_id=${schoolId}`} order={{ id: fair.id }} amountInr={booth.total_inr} test={view.online.test} onPaid={reload} />
          )}
          {view.pay_to && booth.total_inr > 0 && <UpiPay payTo={view.pay_to} amountInr={booth.total_inr} onSend={(utr) => send('POST', { action: 'claim', utr }, 'Thank you. We will check your payment.')} />}
          {!view.online && !view.pay_to && <p className="text-sm text-slate-600">To pay, contact Edcruiter.</p>}
        </div>
      )}
      {booth?.payment === 'paid' && booth.addons.length > 0 && (
        <p className="text-sm text-slate-600 mt-2">Add-ons: {booth.addons.map((a) => `${a.qty} × ${a.name}`).join(', ')}.</p>
      )}
      {!view.can_pay && (!booth || booth.payment === 'unpaid') && <p className="text-sm text-slate-600">Ask your school admin to choose and pay for a booth.</p>}
    </Card>
  );
}

function BoothEditor({ fair, booth, limits, onSave }: { fair: Fair; booth: Booth; limits: BoothLimits; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [form, setForm] = useState({
    headline: booth.headline, about: booth.about, benefits: booth.benefits, location: booth.location, video_url: booth.video_url,
    vacancies: booth.vacancies as (Omit<Vacancy, 'id'> & { id: string })[],
    room_links: booth.room_links, windows: booth.windows, talks: booth.talks as Talk[],
  });
  const featuredUsed = form.vacancies.filter((v) => v.featured).length;
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setVacancy = (i: number, patch: Partial<Vacancy>) => set({ vacancies: form.vacancies.map((v, n) => (n === i ? { ...v, ...patch } : v)) });
  const setWindow = (i: number, patch: Partial<InterviewWindow>) => set({ windows: form.windows.map((w, n) => (n === i ? { ...w, ...patch } : w)) });
  const rooms = Array.from({ length: limits.rooms }, (_, i) => form.room_links[i] ?? '');
  const money = (v: number | null) => v ?? '';

  const text = (name: 'headline' | 'location' | 'video_url', title: string, placeholder = '') => (
    <label className={labelClass}>
      {title}
      <input value={form[name]} placeholder={placeholder} onChange={(e) => set({ [name]: e.target.value })} className={`${inputClass} mt-1`} />
    </label>
  );

  return (
    <Card>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSave(form).finally(() => setBusy(false));
        }}
      >
        <CardHeader title="Your booth page" description="Teachers see this once your booth is paid. You can fill it in before then." />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {text('headline', 'One line about your school')}
          {text('location', 'Where the school is')}
          {text('video_url', 'Video link (optional)', 'https://')}
        </div>
        <label className={labelClass}>About the school<textarea rows={4} value={form.about} onChange={(e) => set({ about: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>What teachers get<textarea rows={3} value={form.benefits} onChange={(e) => set({ benefits: e.target.value })} className={`${inputClass} mt-1`} /></label>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">Vacancies (up to {limits.vacancies})</legend>
          {limits.featured_vacancies > 0 && <p className="text-sm text-slate-500">You can feature {limits.featured_vacancies}: they show first, marked Featured.</p>}
          {form.vacancies.map((v, i) => (
            <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
              <label className={`${labelClass} col-span-2 sm:col-span-3`}>Post<input required value={v.title} onChange={(e) => setVacancy(i, { title: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Subject<input value={v.subject} onChange={(e) => setVacancy(i, { subject: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Openings<input type="number" min={1} value={v.openings} onChange={(e) => setVacancy(i, { openings: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Classes<input value={v.grades} onChange={(e) => setVacancy(i, { grades: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Salary from ₹ a month<input type="number" min={0} value={money(v.salary_min)} onChange={(e) => setVacancy(i, { salary_min: Number(e.target.value) || null })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>to ₹<input type="number" min={0} value={money(v.salary_max)} onChange={(e) => setVacancy(i, { salary_max: Number(e.target.value) || null })} className={`${inputClass} mt-1`} /></label>
              {limits.featured_vacancies > 0 && (
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={!!v.featured} disabled={!v.featured && featuredUsed >= limits.featured_vacancies} onChange={(e) => setVacancy(i, { featured: e.target.checked })} className="w-4 h-4 accent-indigo-600" />
                  Featured
                </label>
              )}
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set({ vacancies: form.vacancies.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" disabled={form.vacancies.length >= limits.vacancies} className={buttonClass('secondary', 'sm')} onClick={() => set({ vacancies: [...form.vacancies, { id: '', title: '', subject: '', grades: '', salary_min: null, salary_max: null, openings: 1 }] })}>
            Add vacancy
          </button>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">Interview rooms</legend>
          <p className="text-sm text-slate-500">A Google Meet or Zoom link for each room. A teacher sees a link only after booking that room.</p>
          {rooms.map((link, i) => (
            <label key={i} className={labelClass}>
              Room {i + 1}
              <input value={link} placeholder="https://" onChange={(e) => set({ room_links: rooms.map((r, n) => (n === i ? e.target.value : r)) })} className={`${inputClass} mt-1`} />
            </label>
          ))}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">Interview times</legend>
          <p className="text-sm text-slate-500">Teachers book these. Add a room link above or no times are offered.</p>
          {form.windows.map((w, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <label className={labelClass}>Day<input type="date" required min={fair.starts_on} max={fair.ends_on} value={w.date} onChange={(e) => setWindow(i, { date: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>From<input type="time" required value={w.from} onChange={(e) => setWindow(i, { from: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>To<input type="time" required value={w.to} onChange={(e) => setWindow(i, { to: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>
                Each interview
                <select value={w.minutes} onChange={(e) => setWindow(i, { minutes: Number(e.target.value) })} className={`${selectClass} mt-1 w-full`}>
                  {[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </label>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set({ windows: form.windows.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ windows: [...form.windows, { date: fair.starts_on, from: fair.day_start, to: fair.day_end, minutes: 15 }] })}>
            Add times
          </button>
        </fieldset>

        {limits.talks > 0 && (
          <TalksEditor value={form.talks} onChange={(talks) => set({ talks })} fair={fair} title={`Your live talks (up to ${limits.talks}). Teachers who registered see the link.`} />
        )}

        <button type="submit" disabled={busy} className={buttonClass('primary')}>{busy ? 'Saving…' : 'Save booth page'}</button>
      </form>
    </Card>
  );
}

function Applicants({ view, send }: { view: View; send: Send }) {
  return (
    <Card>
      <CardHeader title={`Applicants (${view.applicants.length})`} description="Only teachers who applied to your school. Your choice and notes are not shown to them." />
      {!view.contacts_visible && <p className="mb-3 text-sm text-amber-800">The time to see contact details for this fair has ended.</p>}
      {view.applicants.length === 0 && <p className="text-sm text-slate-500">No applications yet.</p>}
      <ul className="divide-y divide-slate-100">
        {view.applicants.map((a) => (
          <li key={a.id} className="py-4 space-y-2 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 break-words">
                <p className="font-semibold text-slate-900">
                  {a.name} <span className="font-normal text-slate-500">for {a.vacancy_title}</span>
                  {a.badge && <> <Badge tone="emerald">{a.badge}</Badge></>}
                  {a.checked_in && <> <Badge tone="emerald">At the fair</Badge></>}
                  {a.interviewed_at && <> <Badge tone="indigo">Interviewed</Badge></>}
                  {a.candidate_id && <> <Badge tone="slate">In Candidates</Badge></>}
                </p>
                {(a.email || a.phone) && <p className="text-slate-600">{[a.phone, a.email].filter(Boolean).join(' · ')}</p>}
              </div>
              <select aria-label={`Decision for ${a.name}`} value={a.decision} onChange={(e) => void send('PATCH', { application_id: a.id, decision: e.target.value }, 'Saved.')} className={selectClass}>
                {DECISIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            {a.profile && (
              <p className="text-slate-600 break-words">
                {[
                  a.profile.subjects.join(', '), a.profile.grades.join(', '), a.profile.boards.join(', '), a.profile.qualification, a.profile.experience_band,
                  a.profile.location, a.profile.current_employer && `Now at ${a.profile.current_employer}`,
                  a.profile.expected_salary_monthly && `Expects ${formatInr(a.profile.expected_salary_monthly)} a month`, a.profile.notice_period && `Notice ${a.profile.notice_period}`,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
            {a.profile?.about && <p className="text-slate-600 whitespace-pre-line break-words">{a.profile.about}</p>}
            {a.interviews.map((i) => (
              <p key={i.starts_at} className="text-indigo-800">
                Interview {indiaDateTime(i.starts_at)} · <a href={i.room_link} target="_blank" rel="noreferrer" className="font-semibold underline">Join room</a>
              </p>
            ))}
            <label className="flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={!!a.interviewed_at} onChange={(e) => void send('PATCH', { application_id: a.id, interviewed: e.target.checked }, 'Saved.')} />
              We spoke to this teacher
            </label>
            <input
              aria-label={`Note about ${a.name}`}
              placeholder="Private note (saves when you leave the box)"
              defaultValue={a.note}
              onBlur={(e) => { if (e.target.value !== a.note) void send('PATCH', { application_id: a.id, note: e.target.value }, 'Note saved.'); }}
              className={inputClass}
            />
            <ReportButton onReport={(reason) => send('POST', { action: 'report', application_id: a.id, reason }, 'Thank you. Edcruiter will look at your report.')} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface Desk {
  live: boolean; desk_open: boolean; rooms: number;
  queue: { id: string; teacher_id: string; name: string; status: 'waiting' | 'called'; room: number; joined_at: string; online: boolean; ticket: number | null; checked_in: boolean }[];
  schedule: { id: string; name: string; starts_at: string; minutes: number; checked_in: boolean }[];
  conversations: { teacher_id: string; name: string; online: boolean; messages: { from: 'school' | 'teacher'; text: string; at: string }[] }[];
}

/** Fair day: open the desk, call teachers from the queue into a room, and chat with applicants. */
function LiveDesk({ view, schoolId }: { view: View; schoolId: string }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [error, setError] = useState('');
  const [talkTo, setTalkTo] = useState('');
  const [message, setMessage] = useState('');
  const url = `/api/fairs/school?school_id=${schoolId}&id=${encodeURIComponent(view.fair.id)}`;
  const load = useCallback(async () => {
    try {
      setDesk(await fairApi<Desk>(`${url}&part=live`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [url]);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const every = window.setInterval(() => void load(), 8_000);
    return () => { window.clearTimeout(first); window.clearInterval(every); };
  }, [load]);
  const act = async (body: Record<string, unknown>) => {
    try {
      await fairApi(url, 'POST', { id: view.fair.id, ...body });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!desk) return <Card><p className="text-sm text-slate-500">{error || 'Loading your desk…'}</p></Card>;
  const thread = desk.conversations.find((c) => c.teacher_id === talkTo);
  const inRoom = (room: number) => desk.queue.find((q) => q.status === 'called' && q.room === room);
  return (
    <Card className="space-y-4">
      <CardHeader
        title="Your desk today"
        description="Teachers who applied to you can queue at your desk. Call the next one into a free room."
        action={<button type="button" className={buttonClass(desk.desk_open ? 'secondary' : 'primary', 'sm')} onClick={() => void act({ action: 'desk', open: !desk.desk_open })}>{desk.desk_open ? 'Close desk' : 'Open desk'}</button>}
      />
      <ErrorNote>{error}</ErrorNote>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {Array.from({ length: desk.rooms }, (_, room) => {
          const who = inRoom(room);
          return (
            <div key={room} className="p-3 rounded-xl border border-slate-200 space-y-2 text-sm">
              <p className="font-semibold text-slate-900">Room {room + 1}{who ? `: ${who.name}` : ': free'}</p>
              <div className="flex flex-wrap gap-2">
                <a href={view.booth?.room_links[room]} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>Open room</a>
                {who && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void act({ action: 'finish', entry_id: who.id })}>Done</button>}
                <button type="button" disabled={!desk.queue.some((q) => q.status === 'waiting')} className={buttonClass('primary', 'sm')} onClick={() => void act({ action: 'call_next', room })}>Call next</button>
              </div>
            </div>
          );
        })}
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-900">Waiting ({desk.queue.filter((q) => q.status === 'waiting').length})</p>
        {desk.queue.filter((q) => q.status === 'waiting').length === 0 && <p className="text-sm text-slate-500">Nobody is waiting.</p>}
        <ol className="list-decimal pl-5 text-sm text-slate-700">
          {desk.queue.filter((q) => q.status === 'waiting').map((q) => <li key={q.id}>{q.ticket ? `No. ${q.ticket}: ` : ''}{q.name}{q.checked_in && ' · at the fair'}{!q.online && ' (away)'}</li>)}
        </ol>
      </div>
      {desk.schedule.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900">Booked interview times ({desk.schedule.length})</p>
          <ul className="text-sm text-slate-700">
            {desk.schedule.map((s) => <li key={s.id}>{indiaDateTime(s.starts_at)} · {s.name}{s.checked_in ? ' · at the fair' : ''}</li>)}
          </ul>
        </div>
      )}
      {desk.conversations.length > 0 && (
        <div className="space-y-2">
          <label className={labelClass}>
            Message an applicant
            <select value={talkTo} onChange={(e) => setTalkTo(e.target.value)} className={`${selectClass} mt-1 w-full`}>
              <option value="">Choose…</option>
              {desk.conversations.map((c) => (
                <option key={c.teacher_id} value={c.teacher_id}>
                  {c.name}{c.online ? ' (online)' : ''}{c.messages.length && c.messages[c.messages.length - 1].from === 'teacher' ? ' • new' : ''}
                </option>
              ))}
            </select>
          </label>
          {thread && (
            <>
              <ul className="max-h-64 overflow-y-auto space-y-1 text-sm">
                {thread.messages.map((m, i) => (
                  <li key={i} className={`p-2 rounded-lg break-words ${m.from === 'school' ? 'bg-indigo-50 ml-8' : 'bg-slate-100 mr-8'}`}>{m.text}</li>
                ))}
              </ul>
              <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); await act({ action: 'message', teacher_id: talkTo, text: message }); setMessage(''); }}>
                <input required maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Message" className={inputClass} />
                <button type="submit" className={buttonClass('primary', 'sm')}>Send</button>
              </form>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

interface FoundTeacher {
  id: string; first_name: string; location: string; subjects: string[]; grades: string[]; boards: string[]; languages: string[];
  qualification: string; experience_band: string; expected_salary_monthly: number | null; notice_period: string; about: string;
  badge: string | null; invited: boolean; applied: boolean;
}

/** Teachers registered for the fair who agreed to be found. No full names or contacts until they apply. */
function FindTeachers({ view, schoolId, send }: { view: View; schoolId: string; send: Send }) {
  const [q, setQ] = useState({ subject: '', location: '', grade: '' });
  const [found, setFound] = useState<{ teachers: FoundTeacher[]; invites_left: number; invites_total: number } | null>(null);
  const [error, setError] = useState('');
  const [vacancy, setVacancy] = useState(view.booth?.vacancies[0]?.id ?? '');
  const [note, setNote] = useState('');
  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    try {
      const p = new URLSearchParams({ school_id: schoolId, id: view.fair.id, part: 'teachers', ...q });
      setFound(await fairApi(`/api/fairs/school?${p}`));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const invite = async (registration_id: string) => {
    await send('POST', { action: 'invite', registration_id, vacancy_id: vacancy, message: note }, 'Invitation sent.');
    await search();
  };
  return (
    <Card className="space-y-3">
      <CardHeader title="Find teachers" description="Teachers at this fair who let schools find them. You see their full name and contacts once they apply." />
      <form onSubmit={search} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <label className={labelClass}>Subject<input value={q.subject} onChange={(e) => setQ({ ...q, subject: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>Classes<input value={q.grade} onChange={(e) => setQ({ ...q, grade: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>Area<input value={q.location} onChange={(e) => setQ({ ...q, location: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <button type="submit" className={buttonClass('primary', 'sm')}>Search</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {found && (
        <>
          <p className="text-sm text-slate-600">{found.invites_left} of {found.invites_total} invites left.</p>
          {view.booth && view.booth.vacancies.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className={labelClass}>
                Invite to
                <select value={vacancy} onChange={(e) => setVacancy(e.target.value)} className={`${selectClass} mt-1 w-full`}>
                  {view.booth.vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
                </select>
              </label>
              <label className={labelClass}>Short message (optional)<input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} mt-1`} /></label>
            </div>
          ) : <p className="text-sm text-amber-800">Add a vacancy to your booth page to invite teachers.</p>}
          {found.teachers.length === 0 && <p className="text-sm text-slate-500">No teachers match yet.</p>}
          <ul className="divide-y divide-slate-100">
            {found.teachers.map((t) => (
              <li key={t.id} className="py-3 flex flex-wrap items-start gap-3 text-sm">
                <div className="flex-1 min-w-48 break-words">
                  <p className="font-semibold text-slate-900">{t.first_name} {t.badge && <Badge tone="emerald">{t.badge}</Badge>}</p>
                  <p className="text-slate-600">
                    {[t.subjects.join(', '), t.grades.join(', '), t.boards.join(', '), t.qualification, t.experience_band, t.location,
                      t.expected_salary_monthly && `Expects ${formatInr(t.expected_salary_monthly)} a month`, t.notice_period && `Notice ${t.notice_period}`].filter(Boolean).join(' · ')}
                  </p>
                  {t.about && <p className="text-slate-500 whitespace-pre-line">{t.about}</p>}
                </div>
                {t.applied ? <Badge tone="emerald">Applied</Badge> : t.invited ? <Badge tone="slate">Invited</Badge> : (
                  <button type="button" disabled={!vacancy || found.invites_left <= 0} className={buttonClass('secondary', 'sm')} onClick={() => void invite(t.id)}>Invite to apply</button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
