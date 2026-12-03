'use client';

/** In the teacher's account: school invitations, recommendations to accept, job alerts and followed schools. */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, Bell, GraduationCap, Mail, MessagesSquare, Users } from 'lucide-react';
import { Badge, buttonClass, Card, CardHeader, inputClass } from '@/components/admin/ui';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import { netApi, timeAgo } from './api';

interface Author { name: string; handle: string | null }
interface Mine {
  follows: { id: string; name: string }[];
  alerts: { followed: boolean; subjects: string[]; city: string; whatsapp: boolean; whatsapp_available: boolean };
  invites: { school_id: string; school_name: string; vacancy_id: string; vacancy_title: string; message: string; at: string }[];
  recommendations: { id: string; status: 'pending' | 'shown'; relationship: string; text: string; created_at: string; author: Author }[];
  groups: string[];
  courses: { title: string; certificate_id: string }[];
}

export default function NetworkCard() {
  const [data, setData] = useState<Mine | null>(null);
  const [subjects, setSubjects] = useState('');
  const [city, setCity] = useState('');
  const [followed, setFollowed] = useState(true);
  const [whatsapp, setWhatsapp] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const take = useCallback((d: Mine) => {
    setData(d);
    setSubjects(d.alerts.subjects.join(', '));
    setCity(d.alerts.city);
    setFollowed(d.alerts.followed);
    setWhatsapp(d.alerts.whatsapp);
  }, []);

  useEffect(() => {
    netApi<Mine>('/api/network/me').then(take).catch((e) => setError(e.message));
  }, [take]);

  const run = async (fn: () => Promise<Mine | void>, done: string) => {
    setError('');
    setOk('');
    try {
      const d = await fn();
      if (d) take(d);
      setOk(done);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!data) return error ? <Card><ErrorNote>{error}</ErrorNote></Card> : null;
  const pending = data.recommendations.filter((r) => r.status === 'pending');

  return (
    <Card>
      <CardHeader
        title="Teacher network"
        description="Schools that invited you, your job alerts, and the community."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/network" className={buttonClass('secondary', 'sm')}><MessagesSquare className="w-4 h-4" /> Community</Link>
            <Link href="/courses" className={buttonClass('secondary', 'sm')}><GraduationCap className="w-4 h-4" /> Courses</Link>
            <Link href="/schools" className={buttonClass('secondary', 'sm')}><Users className="w-4 h-4" /> Schools</Link>
          </div>
        }
      />
      <div className="space-y-6">
        {error && <ErrorNote>{error}</ErrorNote>}
        {ok && <OkNote>{ok}</OkNote>}

        {data.invites.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2"><Mail className="w-4 h-4 text-indigo-600" />Schools that invited you</h3>
            <ul className="divide-y divide-slate-100">
              {data.invites.map((i, n) => (
                <li key={n} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-slate-900"><span className="font-semibold">{i.school_name}</span>{i.vacancy_title ? ` invited you to apply for ${i.vacancy_title}` : ' invited you to look at their jobs'} · <span className="text-slate-500 text-sm">{timeAgo(i.at)}</span></p>
                    {i.message && <p className="text-sm text-slate-600">“{i.message}”</p>}
                  </div>
                  <Link href={i.vacancy_id ? `/jobs/${i.vacancy_id}` : `/schools/${i.school_id}`} className={buttonClass('primary', 'sm')}>{i.vacancy_id ? 'See the job' : 'See the school'}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {pending.length > 0 && (
          <section id="recommendations" className="space-y-2 scroll-mt-24">
            <h3 className="font-semibold text-slate-900 flex items-center gap-2"><Award className="w-4 h-4 text-indigo-600" />Recommendations waiting for you</h3>
            <p className="text-sm text-slate-500">They show on your page only if you accept them.</p>
            <ul className="space-y-3">
              {pending.map((r) => (
                <li key={r.id} className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-sm text-slate-500"><span className="font-semibold text-slate-800">{r.author.name}</span> · {r.relationship}</p>
                  <p className="text-slate-700 whitespace-pre-line">{r.text}</p>
                  <div className="flex gap-2">
                    <button type="button" className={buttonClass('primary', 'sm')} onClick={() => run(() => netApi<Mine>('/api/network/me', 'POST', { action: 'recommendation', id: r.id, decision: 'shown' }), 'It shows on your page now.')}>Show on my page</button>
                    <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => run(() => netApi<Mine>('/api/network/me', 'POST', { action: 'recommendation', id: r.id, decision: 'declined' }), 'Declined.')}>Decline</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2"><Bell className="w-4 h-4 text-indigo-600" />Job alerts by email</h3>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={followed} onChange={(e) => setFollowed(e.target.checked)} />
            New jobs at schools I follow
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Also new jobs anywhere in these subjects</span>
              <input className={`${inputClass} mt-1`} value={subjects} onChange={(e) => setSubjects(e.target.value)} placeholder="Mathematics, Physics" />
            </label>
            <label className="block">
              <span className={labelClass}>Only in this city (optional)</span>
              <input className={`${inputClass} mt-1`} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
            </label>
          </div>
          {data.alerts.whatsapp_available && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
              Also send job alerts to my WhatsApp
            </label>
          )}
          <button
            type="button"
            className={buttonClass('secondary', 'sm')}
            onClick={() => run(() => netApi<Mine>('/api/network/me', 'PUT', { followed, whatsapp, subjects: subjects.split(',').map((s) => s.trim()).filter(Boolean), city }), 'Job alerts saved.')}
          >
            Save job alerts
          </button>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-slate-900">Schools you follow</h3>
          {data.follows.length === 0 ? (
            <p className="text-sm text-slate-500">None yet. <Link href="/schools" className="text-indigo-700 font-semibold">Find schools to follow</Link></p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {data.follows.map((s) => (
                <li key={s.id} className="inline-flex items-center gap-2 pl-3 pr-1 py-1 rounded-full bg-slate-100 text-sm">
                  <Link href={`/schools/${s.id}`} className="text-slate-800 font-medium">{s.name}</Link>
                  <button
                    type="button"
                    className="px-2 py-0.5 rounded-full text-xs text-slate-500 hover:bg-white hover:text-rose-700"
                    aria-label={`Unfollow ${s.name}`}
                    onClick={() => run(async () => { await netApi('/api/network/me', 'POST', { action: 'unfollow', school_id: s.id }); return netApi<Mine>('/api/network/me'); }, `You no longer follow ${s.name}.`)}
                  >
                    Unfollow
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.courses.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900">Your certificates</h3>
            <ul className="flex flex-wrap gap-2">
              {data.courses.map((c) => (
                <li key={c.certificate_id}><Link href={`/certificates/${c.certificate_id}`}><Badge tone="emerald">{c.title}</Badge></Link></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Card>
  );
}
