'use client';

/** A school's fairs: take a booth, pay, build the booth page and go through the applicants. */

import React, { useCallback, useEffect, useState } from 'react';
import { useAdmin } from '@/components/admin/adminContext';
import PayOnline from '@/components/admin/callSpend/PayOnline';
import { Badge, buttonClass, Card, CardHeader, inputClass, PageHeader, selectClass } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import UpiPay, { type PayTo } from '@/components/fairs/UpiPay';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { formatInr } from '@/lib/callBilling';
import { fairDates, indiaDateTime } from '@/lib/fairs/rules';
import type { Booth, Decision, Fair, InterviewWindow, PayState, Vacancy } from '@/lib/fairs/types';
import type { TeacherProfile } from '@/lib/teacherAccounts/types';

interface FairRow { id: string; slug: string; name: string; city: string; starts_on: string; ends_on: string; payment: PayState | null }

interface Applicant {
  id: string; vacancy_title: string; decision: Decision; note: string; name: string; email: string | null; phone: string | null;
  profile: Omit<TeacherProfile, 'teacher_id' | 'updated_at'> | null;
  interviews: { starts_at: string; room_link: string }[];
}

interface View {
  fair: Fair; booth: Booth | null; applicants: Applicant[]; selling: boolean; contacts_visible: boolean;
  pay_to: PayTo | null; online: { test: boolean } | null; can_pay: boolean;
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
          {view.booth && <BoothEditor key={`${view.booth.id}-${view.booth.package.id}-${view.booth.vacancies.map((v) => v.id).join('.')}`} fair={view.fair} booth={view.booth} onSave={(body) => send('PUT', body, 'Booth page saved.')} />}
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
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {fair.packages.map((p) => (
            <div key={p.id} className={`p-4 rounded-xl border flex flex-col gap-2 ${booth?.package.id === p.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}>
              <p className="font-semibold text-slate-900">{p.name}</p>
              <p className="text-2xl font-bold text-slate-900">{formatInr(p.price_inr)}</p>
              <p className="text-sm text-slate-500">{p.max_vacancies} vacancies, {p.rooms} interview room{p.rooms > 1 ? 's' : ''}{p.featured ? ', listed first' : ''}. {p.includes}</p>
              <button type="button" className={`${buttonClass('secondary', 'sm')} mt-auto`} onClick={() => void send('POST', { action: 'ticket', package_id: p.id }, `${p.name} chosen.`)}>
                {booth?.package.id === p.id ? 'Chosen' : 'Choose'}
              </button>
            </div>
          ))}
        </div>
      )}
      {booth && booth.payment === 'unpaid' && view.can_pay && (
        <div className="mt-4 pt-4 border-t border-slate-200 space-y-4">
          <p className="text-sm text-slate-700">{booth.package.name}: <strong>{formatInr(booth.total_inr)}</strong>{booth.gst_inr > 0 && ` including ${formatInr(booth.gst_inr)} GST`}</p>
          {view.online && (
            <PayOnline endpoint={`/api/fairs/school/pay?school_id=${schoolId}`} order={{ id: fair.id }} amountInr={booth.total_inr} test={view.online.test} onPaid={reload} />
          )}
          {view.pay_to && <UpiPay payTo={view.pay_to} amountInr={booth.total_inr} onSend={(utr) => send('POST', { action: 'claim', utr }, 'Thank you. We will check your payment.')} />}
          {!view.online && !view.pay_to && <p className="text-sm text-slate-600">To pay, contact Edcruiter.</p>}
        </div>
      )}
      {!view.can_pay && (!booth || booth.payment === 'unpaid') && <p className="text-sm text-slate-600">Ask your school admin to choose and pay for a booth.</p>}
    </Card>
  );
}

function BoothEditor({ fair, booth, onSave }: { fair: Fair; booth: Booth; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [form, setForm] = useState({
    headline: booth.headline, about: booth.about, benefits: booth.benefits, location: booth.location, video_url: booth.video_url,
    vacancies: booth.vacancies as (Omit<Vacancy, 'id'> & { id: string })[],
    room_links: booth.room_links, windows: booth.windows,
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setVacancy = (i: number, patch: Partial<Vacancy>) => set({ vacancies: form.vacancies.map((v, n) => (n === i ? { ...v, ...patch } : v)) });
  const setWindow = (i: number, patch: Partial<InterviewWindow>) => set({ windows: form.windows.map((w, n) => (n === i ? { ...w, ...patch } : w)) });
  const rooms = Array.from({ length: booth.package.rooms }, (_, i) => form.room_links[i] ?? '');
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
          <legend className="text-sm font-semibold text-slate-900">Vacancies (up to {booth.package.max_vacancies})</legend>
          {form.vacancies.map((v, i) => (
            <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
              <label className={`${labelClass} col-span-2 sm:col-span-3`}>Post<input required value={v.title} onChange={(e) => setVacancy(i, { title: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Subject<input value={v.subject} onChange={(e) => setVacancy(i, { subject: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Openings<input type="number" min={1} value={v.openings} onChange={(e) => setVacancy(i, { openings: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Classes<input value={v.grades} onChange={(e) => setVacancy(i, { grades: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} sm:col-span-2`}>Salary from ₹ a month<input type="number" min={0} value={money(v.salary_min)} onChange={(e) => setVacancy(i, { salary_min: Number(e.target.value) || null })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>to ₹<input type="number" min={0} value={money(v.salary_max)} onChange={(e) => setVacancy(i, { salary_max: Number(e.target.value) || null })} className={`${inputClass} mt-1`} /></label>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set({ vacancies: form.vacancies.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" disabled={form.vacancies.length >= booth.package.max_vacancies} className={buttonClass('secondary', 'sm')} onClick={() => set({ vacancies: [...form.vacancies, { id: '', title: '', subject: '', grades: '', salary_min: null, salary_max: null, openings: 1 }] })}>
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
                <p className="font-semibold text-slate-900">{a.name} <span className="font-normal text-slate-500">for {a.vacancy_title}</span></p>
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
            <input
              aria-label={`Note about ${a.name}`}
              placeholder="Private note (saves when you leave the box)"
              defaultValue={a.note}
              onBlur={(e) => { if (e.target.value !== a.note) void send('PATCH', { application_id: a.id, note: e.target.value }, 'Note saved.'); }}
              className={inputClass}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
