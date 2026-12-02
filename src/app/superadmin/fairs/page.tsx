'use client';

/** The platform owner's fair controls: set up, prices, booths, payments and the numbers. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, buttonClass, Card, CardHeader, inputClass, PageHeader, selectClass } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { formatInr } from '@/lib/callBilling';
import { DEFAULT_PACKAGES, FAIR_STATUSES, fairDates } from '@/lib/fairs/rules';
import type { Fair, FairPackage, PayState } from '@/lib/fairs/types';

const API = '/api/fairs/admin';

interface Overview {
  fairs: Fair[];
  schools: { id: string; name: string }[];
  setup: { teacher_accounts: boolean; upi: boolean; online: boolean };
}

interface Detail {
  fair: Fair;
  booths: {
    id: string; school_name: string; package_name: string; total_inr: number; payment: PayState; payment_ref: string;
    hidden: boolean; vacancies: number; applications: number; bookings: number;
  }[];
  pass_holders: { id: string; name: string; email: string | null; phone: string | null; pass: PayState; ref: string; amount_inr: number }[];
  refunds: { payment_id: string; amount_inr: number }[];
  report: {
    paid_booths: number; waiting_payments: number; registrations: number; applications: number; interviews: number;
    booth_money_inr: number; pass_money_inr: number; profit_inr: number; cost_per_registration_inr: number | null;
    sources: Record<string, number>;
  };
}

type FairForm = Omit<Fair, 'kind' | 'id' | 'fair_id' | 'slug' | 'created_at'>;

const blank: FairForm = {
  name: '', city: '', about: '', starts_on: '', ends_on: '', day_start: '10:00', day_end: '17:00', status: 'draft',
  packages: DEFAULT_PACKAGES, pass_price_inr: 0, pass_includes: '', apply_days_after: 7, school_access_days_after: 30,
  ad_spend_inr: 0, other_costs_inr: 0,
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

      {detail && data && (
        <>
          <Numbers detail={detail} />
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
                {b.package_name} · {formatInr(b.total_inr)}{b.payment_ref && ` · ref ${b.payment_ref}`} · {b.vacancies} vacancies · {b.applications} applications · {b.bookings} interviews
              </span>
            </span>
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
              <label className={`${labelClass} col-span-2 sm:col-span-3`}>What the school gets<input value={p.includes} onChange={(e) => setPack(i, { includes: e.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={p.featured} onChange={(e) => setPack(i, { featured: e.target.checked })} className="w-4 h-4 accent-indigo-600" />Listed first</label>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set({ packages: form.packages.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ packages: [...form.packages, { id: '', name: 'New package', price_inr: 0, max_vacancies: 5, rooms: 1, featured: false, includes: '' }] })}>
            Add package
          </button>
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {field('pass_price_inr', 'Teacher career pass ₹, GST included (0 = not offered)', 'number')}
          {field('pass_includes', 'What the pass includes')}
          {field('apply_days_after', 'Teachers can still apply for (days after)', 'number')}
          {field('school_access_days_after', 'Schools can see contacts for (days after)', 'number')}
          {field('ad_spend_inr', 'Ad spend so far ₹', 'number')}
          {field('other_costs_inr', 'Other costs ₹', 'number')}
        </div>
        {form.pass_price_inr > 0 && (
          <p className="text-sm text-amber-800">Ask a lawyer before charging teachers. The pass is an extra: it never changes who a school sees.</p>
        )}
        <button type="submit" disabled={busy} className={buttonClass('primary')}>{busy ? 'Saving…' : label}</button>
      </form>
    </Card>
  );
}
