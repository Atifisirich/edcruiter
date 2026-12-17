/** The school's public profile, drawn from a SchoolView. Used by the public page and the editor's live preview. */
import React from 'react';
import Link from 'next/link';
import { Briefcase, Building2, CheckCircle2, ExternalLink, IndianRupee, MapPin, Megaphone, Users } from 'lucide-react';
import type { SchoolView } from '@/lib/network/schools';

export interface ProfilePost { id: string; text: string; link?: string; created_at: string }

/** Soft banner colours, picked from the school's name so each school looks its own. */
const BANNERS = [
  'from-indigo-600 via-indigo-500 to-sky-500',
  'from-indigo-700 via-violet-600 to-indigo-500',
  'from-slate-800 via-indigo-700 to-indigo-500',
  'from-sky-600 via-indigo-600 to-violet-600',
];
const bannerOf = (name: string) => BANNERS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % BANNERS.length];

function Section({ id, title, Icon, children }: { id: string; title: string; Icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7">
      <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-slate-900 mb-4"><Icon className="w-5 h-5 text-indigo-600" aria-hidden="true" />{title}</h2>
      {children}
    </section>
  );
}

export default function SchoolProfile({ view, posts = [], actions, preview = false }: { view: SchoolView; posts?: ProfilePost[]; actions?: React.ReactNode; preview?: boolean }) {
  const cities = [...new Set(view.campuses.map((c) => c.location).filter(Boolean))];
  const facts = [view.board, cities.slice(0, 3).join(', ')].filter(Boolean);
  const uid = `sp-${preview ? 'pv' : 'pub'}`;
  return (
    <div className="space-y-4">
      <header className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className={`h-28 sm:h-40 bg-gradient-to-br ${bannerOf(view.name)} relative`} aria-hidden="true">
          {view.photos[0] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={view.photos[0]} alt="" className="absolute inset-0 w-full h-full object-cover opacity-40 mix-blend-luminosity" />
          )}
        </div>
        <div className="px-5 sm:px-7 pb-6">
          <div className="-mt-10 sm:-mt-12 flex items-end justify-between gap-3">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white border-4 border-white shadow-sm ring-1 ring-slate-200 flex items-center justify-center overflow-hidden shrink-0">
              {view.logo_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={view.logo_url} alt={`${view.name} logo`} className="w-full h-full object-contain" />
                : <Building2 className="w-9 h-9 text-indigo-600" aria-hidden="true" />}
            </div>
            {actions && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
          </div>
          <div className="mt-3 space-y-2">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 break-words">{view.name}</h1>
            {view.tagline && <p className="text-base sm:text-lg text-slate-700">{view.tagline}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
              {facts.map((f) => <span key={f} className="inline-flex items-center gap-1">{f === view.board ? null : <MapPin className="w-4 h-4" aria-hidden="true" />}{f}</span>)}
              <span className="inline-flex items-center gap-1"><Users className="w-4 h-4" aria-hidden="true" />{view.followers} follower{view.followers === 1 ? '' : 's'}</span>
              {view.website && (
                <a href={view.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline">
                  Website <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </div>
      </header>

      <Section id={`${uid}-jobs`} title={`Open jobs (${view.jobs.length})`} Icon={Briefcase}>
        {view.jobs.length === 0 ? (
          <p className="text-slate-600">No open jobs right now. Follow the school to hear when it posts one.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {view.jobs.map((j) => (
              <li key={j.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{j.title}</p>
                  <p className="text-sm text-slate-500">{[j.subject, j.segment, j.location, j.salary_range].filter(Boolean).join(' · ')}</p>
                </div>
                {preview
                  ? <span className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold">View and apply</span>
                  : <Link href={`/jobs/${j.id}`} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">View and apply</Link>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {view.about && (
        <Section id={`${uid}-about`} title="About the school" Icon={Building2}>
          <p className="text-slate-700 whitespace-pre-line break-words">{view.about}</p>
        </Section>
      )}

      {(view.why_join.length > 0 || view.salary_note) && (
        <Section id={`${uid}-why`} title="Why teach here" Icon={CheckCircle2}>
          {view.why_join.length > 0 && (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {view.why_join.map((w) => <li key={w} className="flex gap-2 text-slate-700"><CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />{w}</li>)}
            </ul>
          )}
          {view.salary_note && (
            <p className="mt-4 flex gap-2 rounded-xl bg-indigo-50 text-indigo-900 px-4 py-3 text-sm"><IndianRupee className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />{view.salary_note}</p>
          )}
        </Section>
      )}

      {view.photos.length > 0 && (
        <Section id={`${uid}-photos`} title="Life at the school" Icon={Building2}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {view.photos.map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={p} alt={`${view.name} photo ${i + 1}`} loading="lazy" className="w-full aspect-square object-cover rounded-xl border border-slate-200" />
            ))}
          </div>
        </Section>
      )}

      {view.campuses.length > 0 && (
        <Section id={`${uid}-campus`} title={`Campus${view.campuses.length === 1 ? '' : 'es'}`} Icon={MapPin}>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {view.campuses.map((c, i) => (
              <li key={i} className="rounded-xl border border-slate-200 px-4 py-3 text-slate-700">
                <span className="font-semibold text-slate-900">{c.name}</span>{c.location && <span className="block text-sm text-slate-500">{c.location}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {posts.length > 0 && (
        <Section id={`${uid}-updates`} title="Updates" Icon={Megaphone}>
          <ul className="space-y-4">
            {posts.map((p) => (
              <li key={p.id} className="border-l-2 border-indigo-200 pl-4">
                <p className="text-slate-700 whitespace-pre-line break-words">{p.text}</p>
                {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="text-sm text-indigo-700 font-semibold break-all">{p.link}</a>}
                <p className="text-xs text-slate-500 mt-1">{new Date(p.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(view.website || view.campuses.length > 0) && (
        <Section id={`${uid}-contact`} title="Contact" Icon={ExternalLink}>
          <p className="text-slate-700 text-sm">
            Apply to an open job above and the school hears from you directly.
            {view.website && <> To know more first, visit <a href={view.website} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-700 font-semibold break-all">{view.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>.</>}
          </p>
        </Section>
      )}
    </div>
  );
}
