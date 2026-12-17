'use client';

/** The platform owner's fair controls: set up, prices, booths, payments and the numbers. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, buttonClass, Card, CardHeader, inputClass, PageHeader, selectClass } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import OwnerFairDay from '@/components/fairs/OwnerFairDay';
import TalksEditor from '@/components/fairs/TalksEditor';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { formatInr } from '@/lib/callBilling';
import { ADDON_KINDS, DEFAULT_ADDONS, DEFAULT_PACKAGES, FAIR_STATUSES, fairDates, indiaDateTime } from '@/lib/fairs/rules';
import type { Coupon, Fair, FairAddon, FairPackage, PayState, Sponsor } from '@/lib/fairs/types';

const API = '/api/fairs/admin';

type CouponRow = Coupon & { used: number; school_name: string };

interface Overview {
  fairs: Fair[];
  coupons: CouponRow[];
  schools: { id: string; name: string }[];
  setup: { teacher_accounts: boolean; upi: boolean; online: boolean };
}

interface Detail {
  fair: Fair;
  booths: {
    id: string; school_name: string; package_name: string; total_inr: number; payment: PayState; payment_ref: string;
    hidden: boolean; vacancies: number; applications: number; bookings: number;
    addons: string[]; coupon_code: string; discount_inr: number; teachers: number; below_guarantee: boolean; guarantee_coupon: string | null;
  }[];
  pass_holders: { id: string; name: string; email: string | null; phone: string | null; pass: PayState; ref: string; amount_inr: number }[];
  refunds: { payment_id: string; amount_inr: number }[];
  report: {
    paid_booths: number; waiting_payments: number; registrations: number; applications: number; interviews: number;
    booth_money_inr: number; pass_money_inr: number; sponsor_money_inr: number; profit_inr: number; cost_per_registration_inr: number | null;
    sources: Record<string, number>; fair_over: boolean;
  };
  live: {
    live: boolean; teachers_online: number; schools_online: number; blocked: number;
    desks: { school_name: string; desk_open: boolean; online: boolean; waiting: number; in_rooms: number }[];
    reports: {
      id: string; by: 'school' | 'teacher'; reason: string; status: 'open' | 'closed'; at: string; school_name: string;
      teacher_id: string; teacher_name: string; teacher_blocked: boolean; booth_id: string;
    }[];
  };
}

type FairForm = Omit<Fair, 'kind' | 'id' | 'fair_id' | 'slug' | 'created_at'>;

const blank: FairForm = {
  name: '', city: '', about: '', starts_on: '', ends_on: '', day_start: '10:00', day_end: '17:00', status: 'draft',
  packages: DEFAULT_PACKAGES, pass_price_inr: 0, pass_includes: '', apply_days_after: 7, school_access_days_after: 30,
  ad_spend_inr: 0, other_costs_inr: 0, pass_masterclass_url: '', early_bird_until: '', early_bird_percent: 0, addons: DEFAULT_ADDONS,
  sponsors: [], talks: [], guarantee_min: 30, whatsapp_reminders: false,
};

const PAYMENT: Record<PayState, { label: string; tone: 'emerald' | 'amber' | 'slate' }> = {
  paid: { label: 'Paid', tone: 'emerald' },
  claimed: { label: 'Check payment', tone: 'amber' },
  unpaid: { label: 'Not paid', tone: 'slate' },
};

export default function SuperAdminFairsPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const loadList = useCallback(async () => {
    try {
      setData(await fairApi<Overview>(API));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  const open = async (id: string) => {
    setError('');
    setSaved('');
    setCreating(false);
    try {
      setDetail(await fairApi<Detail>(`${API}?id=${encodeURIComponent(id)}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  /** Runs a change, then reads the open fair again. */
  const change = async (body: Record<string, unknown>, done: string) => {
    if (!detail) return;
    setError('');
    setSaved('');
    try {
      await fairApi(API, 'PATCH', { id: detail.fair.id, ...body });
      await Promise.all([open(detail.fair.id), loadList()]);
      setSaved(done);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const create = async (form: FairForm) => {
    setError('');
    try {
      const { fair } = await fairApi<{ fair: Fair }>(API, 'POST', form);
      await loadList();
      await open(fair.id);
      setSaved('Fair created.');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-5">
      <Link href="/superadmin" className="text-sm font-semibold text-indigo-600 hover:underline">← Super admin</Link>
      <PageHeader
        title="Hiring fairs"
        description="Set up online recruitment fairs, price the booths and follow the money."
        actions={<button type="button" className={buttonClass('primary')} onClick={() => { setCreating(true); setDetail(null); setSaved(''); setError(''); }}>New fair</button>}
      />
      <ErrorNote>{error}</ErrorNote>
      <OkNote>{saved}</OkNote>
      {data && !data.setup.teacher_accounts && <ErrorNote>Teacher accounts are switched off on this server, so teachers cannot join a fair.</ErrorNote>}
      {data && !data.setup.upi && !data.setup.online && (
        <ErrorNote>No way to take payment is set up. Add your invoice and UPI details under AI Call Billing on the super admin page, or set the Razorpay keys.</ErrorNote>
      )}

      {data && data.fairs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.fairs.map((f) => (
            <button key={f.id} type="button" onClick={() => void open(f.id)} aria-pressed={detail?.fair.id === f.id} className={buttonClass(detail?.fair.id === f.id ? 'primary' : 'secondary', 'sm')}>
              {f.name} · {FAIR_STATUSES.find((s) => s.value === f.status)?.label}
            </button>
          ))}
        </div>
      )}
      {data && data.fairs.length === 0 && !creating && <Card><p className="text-sm text-slate-600">No fairs yet. Press “New fair” to set up the first one.</p></Card>}

      {creating && <FairEditor key="new" initial={blank} onSave={create} label="Create fair" />}
      {data && !detail && !creating && <Coupons data={data} reload={loadList} />}

      {detail && data && (
        <>
          <Numbers detail={detail} />
          <LiveRoom detail={detail} change={change} reload={() => open(detail.fair.id)} />
          {detail.fair.status !== 'draft' && <OwnerFairDay key={detail.fair.id} api={API} fairId={detail.fair.id} />}
          <Booths detail={detail} schools={data.schools} change={change} />
          {detail.pass_holders.length > 0 && (
            <Card>
              <CardHeader title="Career passes" description="Teachers who paid, or say they have. Deliver what the pass includes to those who paid." />
              <ul className="divide-y divide-slate-100">
                {detail.pass_holders.map((p) => (
                  <li key={p.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
                    <span className="flex-1 min-w-0 break-words"><strong>{p.name}</strong> · {p.email} · {p.phone} · {formatInr(p.amount_inr)} · ref {p.ref}</span>
                    <Badge tone={PAYMENT[p.pass].tone}>{PAYMENT[p.pass].label}</Badge>
                    {p.pass === 'claimed' && (
                      <>
                        <button type="button" className={buttonClass('primary', 'sm')} onClick={() => void change({ registration_id: p.id, approve: true }, 'Pass confirmed.')}>Money received</button>
                        <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void change({ registration_id: p.id, approve: false }, 'Pass payment rejected.')}>Not found</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <FairEditor key={detail.fair.id} initial={detail.fair} onSave={(form) => change({ fair: form }, 'Fair saved.')} label="Save fair" />
          <Coupons data={data} reload={loadList} fairId={detail.fair.id} />
        </>
      )}
    </div>
  );
}

function Numbers({ detail }: { detail: Detail }) {
  const r = detail.report;
  const stats: [string, string | number][] = [
    ['Paid booths', r.paid_booths], ['Teachers registered', r.registrations], ['Applications', r.applications], ['Interviews booked', r.interviews],
    ['Booth money, before GST', formatInr(r.booth_money_inr)], ['Pass money, before GST', formatInr(r.pass_money_inr)],
    ['Sponsor money', formatInr(r.sponsor_money_inr)],
    [r.profit_inr < 0 ? 'Loss so far' : 'Profit so far', formatInr(Math.abs(r.profit_inr))],
    ['Ad cost per teacher', r.cost_per_registration_inr === null ? 'No teachers yet' : formatInr(r.cost_per_registration_inr)],
  ];
  const link = `/fairs/${detail.fair.slug}`;
  return (
    <Card>
      <CardHeader title={detail.fair.name} description={`${fairDates(detail.fair)}. Profit is money received minus the ad spend and other costs you enter below.`} />
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-xl font-bold text-slate-900 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {Object.keys(r.sources).length > 0 && (
        <p className="mt-4 text-sm text-slate-600">Teachers came from: {Object.entries(r.sources).map(([s, n]) => `${s} ${n}`).join(', ')}</p>
      )}
      <p className="mt-2 text-sm text-slate-600 break-words">
        Teacher page: <a href={link} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">{link}</a>.
        Add <code>?src=name</code> to an ad&apos;s link to see where teachers came from.
      </p>
      {detail.refunds.length > 0 && (
        <p className="mt-2 text-sm font-semibold text-rose-700 break-words">
          To refund: {detail.refunds.map((x) => `${formatInr(x.amount_inr)} (${x.payment_id})`).join(', ')}
        </p>
      )}
    </Card>
  );
}

function Booths({ detail, schools, change }: { detail: Detail; schools: Overview['schools']; change: (body: Record<string, unknown>, done: string) => Promise<void> }) {
  const [schoolId, setSchoolId] = useState('');
  const [packageId, setPackageId] = useState('');
  return (
    <Card>
      <CardHeader title="School booths" description="A booth is public once it is paid. Hide one to take it off the page." />
      {detail.booths.length === 0 && <p className="text-sm text-slate-500">No school has chosen a booth yet.</p>}
      <ul className="divide-y divide-slate-100">
        {detail.booths.map((b) => (
          <li key={b.id} className="py-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1 min-w-48">
              <strong className="block">{b.school_name}</strong>
              <span className="text-slate-500 break-words">
                {b.package_name}{b.addons.length > 0 && ` + ${b.addons.join(', ')}`} · {formatInr(b.total_inr)}
                {b.discount_inr > 0 && ` (${formatInr(b.discount_inr)} off${b.coupon_code ? `, code ${b.coupon_code}` : ''})`}
                {b.payment_ref && ` · ref ${b.payment_ref}`} · {b.vacancies} vacanc{b.vacancies === 1 ? 'y' : 'ies'} · {b.teachers} teacher{b.teachers === 1 ? '' : 's'} applied · {b.bookings} interview{b.bookings === 1 ? '' : 's'}
              </span>
              {b.below_guarantee && (
                <span className="block text-rose-700">
                  Below the {detail.fair.guarantee_min}-teacher guarantee.{' '}
                  {b.guarantee_coupon ? <>Half-price code given: <strong>{b.guarantee_coupon}</strong></> : detail.report.fair_over ? '' : 'Decide after the fair ends.'}
                </span>
              )}
            </span>
            {b.below_guarantee && !b.guarantee_coupon && detail.report.fair_over && (
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void change({ booth_id: b.id, action: 'guarantee' }, 'Half-price code made. Send it to the school.')}>Give 50% code</button>
            )}
            {b.payment === 'paid' && detail.fair.addons.length > 0 && <GiveAddon fair={detail.fair} onGive={(addon_id) => change({ booth_id: b.id, action: 'addon', addon_id }, 'Add-on given.')} />}
            <Badge tone={PAYMENT[b.payment].tone}>{PAYMENT[b.payment].label}</Badge>
            {b.hidden && <Badge tone="rose">Hidden</Badge>}
            {b.payment !== 'paid' && (
              <button type="button" className={buttonClass('primary', 'sm')} onClick={() => void change({ booth_id: b.id, action: 'confirm' }, 'Payment confirmed.')}>Money received</button>
            )}
            {b.payment === 'claimed' && (
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void change({ booth_id: b.id, action: 'reject' }, 'Payment rejected.')}>Not found</button>
            )}
            <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void change({ booth_id: b.id, action: b.hidden ? 'show' : 'hide' }, b.hidden ? 'Booth shown.' : 'Booth hidden.')}>
              {b.hidden ? 'Show' : 'Hide'}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">Give a free booth:</span>
        <select aria-label="School" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} className={selectClass}>
          <option value="">School…</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select aria-label="Package" value={packageId} onChange={(e) => setPackageId(e.target.value)} className={selectClass}>
          <option value="">Package…</option>
          {detail.fair.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <button type="button" disabled={!schoolId || !packageId} className={buttonClass('secondary', 'sm')} onClick={() => void change({ school_id: schoolId, package_id: packageId }, 'Free booth given.')}>
          Give booth
        </button>
      </div>
    </Card>
  );
}

function FairEditor({ initial, onSave, label }: { initial: FairForm; onSave: (form: FairForm) => Promise<void>; label: string }) {
  const [form, setForm] = useState<FairForm>(initial);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<FairForm>) => setForm((f) => ({ ...f, ...patch }));
  const setPack = (i: number, patch: Partial<FairPackage>) => set({ packages: form.packages.map((p, n) => (n === i ? { ...p, ...patch } : p)) });

  const field = (name: keyof FairForm, title: string, type = 'text') => (
    <label className={labelClass}>
      {title}
      <input
        type={type}
        min={type === 'number' ? 0 : undefined}
        value={String(form[name])}
        onChange={(e) => set({ [name]: type === 'number' ? Number(e.target.value) : e.target.value })}
        className={`${inputClass} mt-1`}
      />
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
        <CardHeader title="Settings" description="The web address is made from the first name and does not change later." />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {field('name', 'Fair name')}
          {field('city', 'City or region')}
          {field('starts_on', 'First day', 'date')}
          {field('ends_on', 'Last day', 'date')}
          {field('day_start', 'Opens at', 'time')}
          {field('day_end', 'Closes at', 'time')}
          <label className={labelClass}>
            Status
            <select value={form.status} onChange={(e) => set({ status: e.target.value as Fair['status'] })} className={`${selectClass} mt-1 w-full`}>
              {FAIR_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}: {s.hint}</option>)}
            </select>
          </label>
        </div>
        <label className={labelClass}>
          About the fair (teachers see this)
          <textarea rows={3} value={form.about} onChange={(e) => set({ about: e.target.value })} className={`${inputClass} mt-1`} />
        </label>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-900">Booth packages (price before GST)</legend>
          {form.packages.map((p, i) => (
            <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
              <label className={`${labelClass} col-span-2`}>Name<input value={p.name} onChange={(e) => setPack(i, { name: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Price ₹<input type="number" min={0} value={p.price_inr} onChange={(e) => setPack(i, { price_inr: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Vacancies<input type="number" min={1} value={p.max_vacancies} onChange={(e) => setPack(i, { max_vacancies: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Rooms<input type="number" min={1} value={p.rooms} onChange={(e) => setPack(i, { rooms: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Teacher invites<input type="number" min={0} value={p.invites} onChange={(e) => setPack(i, { invites: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={labelClass}>Live talks<input type="number" min={0} value={p.talks} onChange={(e) => setPack(i, { talks: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
              <label className={`${labelClass} col-span-2 sm:col-span-3`}>What the school gets<input value={p.includes} onChange={(e) => setPack(i, { includes: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={p.featured} onChange={(e) => setPack(i, { featured: e.target.checked })} className="w-4 h-4 accent-indigo-600" />Listed first</label>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set({ packages: form.packages.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ packages: [...form.packages, { id: '', name: 'New package', price_inr: 0, max_vacancies: 5, rooms: 1, featured: false, invites: 0, talks: 0, includes: '' }] })}>
            Add package
          </button>
        </fieldset>

        <Addons value={form.addons} onChange={(addons) => set({ addons })} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {field('early_bird_until', 'Early-bird price until (empty = none)', 'date')}
          {field('early_bird_percent', 'Early-bird discount %', 'number')}
          {field('guarantee_min', 'Booth guarantee: teachers per booth (0 = none)', 'number')}
        </div>
        <Sponsors value={form.sponsors} onChange={(sponsors) => set({ sponsors })} />
        <TalksEditor value={form.talks} onChange={(talks) => set({ talks })} fair={form} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {field('pass_price_inr', 'Teacher career pass ₹, GST included (0 = not offered)', 'number')}
          {field('pass_includes', 'What the pass includes')}
          {field('pass_masterclass_url', 'Masterclass video link for pass holders')}
          {field('apply_days_after', 'Teachers can still apply for (days after)', 'number')}
          {field('school_access_days_after', 'Schools can see contacts for (days after)', 'number')}
          {field('ad_spend_inr', 'Ad spend so far ₹', 'number')}
          {field('other_costs_inr', 'Other costs ₹', 'number')}
        </div>
        {form.pass_price_inr > 0 && (
          <p className="text-sm text-amber-800">Ask a lawyer before charging teachers. The pass is an extra: it never changes who a school sees.</p>
        )}
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.whatsapp_reminders} onChange={(e) => set({ whatsapp_reminders: e.target.checked })} className="mt-0.5 w-4 h-4 accent-indigo-600" />
          <span>Send interview reminders on WhatsApp as well as email. Turn this on only after Meta approves the <code>fair_interview_reminder</code> template.</span>
        </label>
        <button type="submit" disabled={busy} className={buttonClass('primary')}>{busy ? 'Saving…' : label}</button>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- more editors

function GiveAddon({ fair, onGive }: { fair: Fair; onGive: (id: string) => Promise<void> }) {
  const [id, setId] = useState('');
  return (
    <span className="flex items-center gap-1">
      <select aria-label="Add-on to give" value={id} onChange={(e) => setId(e.target.value)} className={selectClass}>
        <option value="">Give add-on…</option>
        {fair.addons.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      {id && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void onGive(id).then(() => setId(''))}>Give</button>}
    </span>
  );
}

function Addons({ value, onChange }: { value: FairAddon[]; onChange: (v: FairAddon[]) => void }) {
  const setOne = (i: number, patch: Partial<FairAddon>) => onChange(value.map((a, n) => (n === i ? { ...a, ...patch } : a)));
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-slate-900">Add-ons schools can buy with a booth (price before GST)</legend>
      {value.map((a, i) => (
        <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <label className={`${labelClass} col-span-2`}>Name<input value={a.name} onChange={(e) => setOne(i, { name: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Price ₹<input type="number" min={0} value={a.price_inr} onChange={(e) => setOne(i, { price_inr: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>
            Adds
            <select value={a.adds} onChange={(e) => setOne(i, { adds: e.target.value as FairAddon['adds'] })} className={`${selectClass} mt-1 w-full`}>
              {ADDON_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </label>
          <label className={labelClass}>How many<input type="number" min={1} value={a.amount} onChange={(e) => setOne(i, { amount: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Most per school<input type="number" min={1} value={a.max_qty} onChange={(e) => setOne(i, { max_qty: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
          <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onChange([...value, { id: '', name: 'New add-on', price_inr: 0, adds: 'room', amount: 1, max_qty: 5 }])}>Add add-on</button>
    </fieldset>
  );
}

function Sponsors({ value, onChange }: { value: Sponsor[]; onChange: (v: Sponsor[]) => void }) {
  const setOne = (i: number, patch: Partial<Sponsor>) => onChange(value.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-slate-900">Sponsors (shown on the fair page)</legend>
      {value.map((x, i) => (
        <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <label className={`${labelClass} col-span-2`}>Name<input value={x.name} onChange={(e) => setOne(i, { name: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Level<input value={x.tier} placeholder="Gold" onChange={(e) => setOne(i, { tier: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Paid ₹<input type="number" min={0} value={x.amount_inr} onChange={(e) => setOne(i, { amount_inr: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
          <label className={`${labelClass} col-span-2`}>Website<input value={x.link} placeholder="https://" onChange={(e) => setOne(i, { link: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={`${labelClass} col-span-2 sm:col-span-4`}>Logo image link<input value={x.logo_url} placeholder="https://" onChange={(e) => setOne(i, { logo_url: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onChange([...value, { id: '', name: '', tier: '', link: '', logo_url: '', amount_inr: 0 }])}>Add sponsor</button>
    </fieldset>
  );
}

function LiveRoom({ detail, change, reload }: { detail: Detail; change: (body: Record<string, unknown>, done: string) => Promise<void>; reload: () => Promise<void> }) {
  const l = detail.live;
  // On fair day the numbers move: read them again every 20 seconds.
  useEffect(() => {
    if (!l.live) return;
    const t = window.setInterval(() => void reload(), 20_000);
    return () => window.clearInterval(t);
  }, [l.live, reload]);
  const open = l.reports.filter((r) => r.status === 'open');
  if (!l.live && !l.reports.length) return null;
  return (
    <Card>
      <CardHeader title={l.live ? 'Live room' : 'Reports'} description={l.live ? 'Updates every 20 seconds.' : 'Reports of bad behaviour from teachers and schools.'} />
      {l.live && (
        <>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
            {([['Teachers online', l.teachers_online], ['Schools online', l.schools_online], ['Desks open', l.desks.filter((d) => d.desk_open).length], ['Teachers waiting', l.desks.reduce((n, d) => n + d.waiting, 0)]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="text-xl font-bold text-slate-900">{v}</dd></div>
            ))}
          </dl>
          <ul className="divide-y divide-slate-100 mb-4">
            {l.desks.map((d) => (
              <li key={d.school_name} className="py-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1 min-w-40 font-medium">{d.school_name}</span>
                <Badge tone={d.online ? 'emerald' : 'slate'}>{d.online ? 'Online' : 'Away'}</Badge>
                <Badge tone={d.desk_open ? 'indigo' : d.online ? 'amber' : 'rose'}>{d.desk_open ? 'Desk open' : 'Desk closed'}</Badge>
                <span className="text-slate-600">{d.waiting} waiting · {d.in_rooms} in interview</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {l.reports.length > 0 && (
        <>
          <p className="text-sm font-semibold text-slate-900 mb-1">Reports ({open.length} open)</p>
          <ul className="divide-y divide-slate-100">
            {l.reports.map((r) => (
              <li key={r.id} className="py-3 space-y-1 text-sm">
                <p className="break-words">
                  <strong>{r.by === 'teacher' ? `${r.teacher_name} reported ${r.school_name}` : `${r.school_name} reported ${r.teacher_name}`}</strong>
                  <span className="text-slate-500"> · {indiaDateTime(r.at)}</span> {r.status === 'closed' && <Badge tone="slate">Closed</Badge>}
                </p>
                <p className="text-slate-700 whitespace-pre-line break-words">{r.reason}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void change({ teacher_id: r.teacher_id, block: !r.teacher_blocked }, r.teacher_blocked ? 'Teacher let back in.' : 'Teacher removed from the fair.')}>
                    {r.teacher_blocked ? 'Let teacher back in' : 'Remove teacher from fair'}
                  </button>
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void change({ booth_id: r.booth_id, action: 'hide' }, 'Booth hidden.')}>Hide school&apos;s booth</button>
                  {r.status === 'open' && <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void change({ report_id: r.id }, 'Report closed.')}>Close report</button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function Coupons({ data, reload, fairId }: { data: Overview; reload: () => Promise<void>; fairId?: string }) {
  const empty = { code: '', percent_off: 10, amount_off_inr: 0, max_uses: 10, until: '', school_id: '', fair_id: fairId ?? 'all', note: '' };
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDone('');
    try {
      await fairApi(API, 'POST', { coupon: form });
      setForm(empty);
      await reload();
      setDone('Code saved.');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (code: string) => {
    setError('');
    try {
      await fairApi(`${API}?code=${encodeURIComponent(code)}`, 'DELETE');
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const fairName = (id: string) => (id === 'all' ? 'Any fair' : data.fairs.find((f) => f.id === id)?.name ?? id);
  return (
    <Card>
      <CardHeader title="Discount codes" description="Schools type a code when they choose a booth. The early-bird discount comes off first." />
      <ErrorNote>{error}</ErrorNote>
      <OkNote>{done}</OkNote>
      {data.coupons.length > 0 && (
        <ul className="divide-y divide-slate-100 mb-4">
          {data.coupons.map((c) => (
            <li key={c.id} className="py-2 flex flex-wrap items-center gap-3 text-sm">
              <span className="flex-1 min-w-48 break-words">
                <strong>{c.id}</strong> · {c.percent_off ? `${c.percent_off}% off` : ''}{c.percent_off && c.amount_off_inr ? ' + ' : ''}{c.amount_off_inr ? `${formatInr(c.amount_off_inr)} off` : ''}
                {' '}· used {c.used} of {c.max_uses} · {fairName(c.fair_id)}{c.school_name && ` · only ${c.school_name}`}{c.until && ` · until ${c.until}`}{c.note && ` · ${c.note}`}
              </span>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void remove(c.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={save} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <label className={labelClass}>Code<input required value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>% off<input type="number" min={0} max={100} value={form.percent_off} onChange={(e) => set({ percent_off: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>or ₹ off<input type="number" min={0} value={form.amount_off_inr} onChange={(e) => set({ amount_off_inr: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>Uses<input type="number" min={1} value={form.max_uses} onChange={(e) => set({ max_uses: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>Last day<input type="date" value={form.until} onChange={(e) => set({ until: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <label className={labelClass}>
          Fair
          <select value={form.fair_id} onChange={(e) => set({ fair_id: e.target.value })} className={`${selectClass} mt-1 w-full`}>
            <option value="all">Any fair</option>
            {data.fairs.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          Only for
          <select value={form.school_id} onChange={(e) => set({ school_id: e.target.value })} className={`${selectClass} mt-1 w-full`}>
            <option value="">Any school</option>
            {data.schools.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className={labelClass}>Note<input value={form.note} onChange={(e) => set({ note: e.target.value })} className={`${inputClass} mt-1`} /></label>
        <button type="submit" className={buttonClass('primary', 'sm')}>Save code</button>
      </form>
    </Card>
  );
}
