'use client';

/** The school's public page on Edcruiter: what teachers see before they apply or follow. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, ExternalLink, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { buttonClass, Card, CardHeader, inputClass, PageHeader, ProgressBar, SaveBar } from '@/components/admin/ui';
import SchoolProfile from '@/components/school/SchoolProfile';
import { completeness } from '@/components/school/completeness';
import { netApi } from '@/components/network/api';
import SchoolPosts from '@/components/network/SchoolPosts';
import { squarePhoto } from '@/components/teacherAccounts/PageEditor';
import { ErrorNote, labelClass, OkNote } from '@/components/teacherAccounts/parts';
import type { SchoolView } from '@/lib/network/schools';
import type { SchoolPage } from '@/lib/network/types';

interface Form { tagline: string; about: string; website: string; why_join: string[]; photos: string[]; salary_note: string }
const EMPTY: Form = { tagline: '', about: '', website: '', why_join: [], photos: [], salary_note: '' };
const formOf = (p: SchoolPage | null): Form => (p ? { tagline: p.tagline, about: p.about, website: p.website, why_join: p.why_join, photos: p.photos, salary_note: p.salary_note } : EMPTY);

export default function SchoolPageEditor() {
  const { schoolId } = useAdmin();
  const url = `/api/network/school?school_id=${schoolId}`;
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSavedForm] = useState<Form | null>(null);
  const [view, setView] = useState<SchoolView | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    let cancelled = false;
    netApi<{ page: SchoolPage | null; view: SchoolView | null }>(url)
      .then((d) => { if (!cancelled) { setForm(formOf(d.page)); setSavedForm(formOf(d.page)); setView(d.view); } })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [url]);

  if (!form) return <div className="space-y-4"><PageHeader title="School page" />{error ? <ErrorNote>{error}</ErrorNote> : <p className="text-slate-500">Loading…</p>}</div>;
  const set = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); setOk(''); };
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const d = await netApi<{ page: SchoolPage; view: SchoolView | null }>(url, 'PUT', { ...form, why_join: form.why_join.filter((w) => w.trim()) });
      setForm(formOf(d.page));
      setSavedForm(formOf(d.page));
      setView(d.view);
      setOk('Saved. Teachers see the new page now.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setError('');
    try {
      const add = await Promise.all([...files].slice(0, 4 - form.photos.length).map(squarePhoto));
      set({ photos: [...form.photos, ...add] });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const score = completeness(form);
  const preview: SchoolView = {
    id: schoolId,
    name: view?.name ?? 'Your school',
    logo_url: view?.logo_url ?? '',
    board: view?.board ?? '',
    tagline: form.tagline,
    about: form.about,
    website: form.website,
    why_join: form.why_join.filter((w) => w.trim()),
    photos: form.photos,
    salary_note: form.salary_note,
    campuses: view?.campuses ?? [],
    jobs: view?.jobs ?? [],
    followers: view?.followers ?? 0,
  };

  return (
    <div className="space-y-5 max-w-6xl">
      <PageHeader
        title="School page"
        description="Your public page on Edcruiter. Teachers see it from your job posts and the school list, and can follow you to hear about new jobs."
        actions={view && <Link href={`/schools/${schoolId}`} target="_blank" className={buttonClass('secondary')}>Open the page <ExternalLink className="w-4 h-4" /></Link>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {ok && <OkNote>{ok}</OkNote>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] gap-6 items-start">
        <div className="space-y-5 min-w-0">
          <Card>
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="font-bold text-slate-900">Page strength: {score.percent}%</p>
              {view && <p className="text-xs text-slate-500">{view.followers} follower{view.followers === 1 ? '' : 's'} · {view.jobs.length} open job{view.jobs.length === 1 ? '' : 's'}</p>}
            </div>
            <ProgressBar percent={score.percent} tone={score.percent >= 80 ? 'emerald' : 'indigo'} />
            {score.todo.length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {score.todo.map((t) => <li key={t.key} className="flex items-center gap-2 text-sm text-slate-600"><Circle className="w-4 h-4 text-slate-300 shrink-0" aria-hidden="true" />{t.label}</li>)}
              </ul>
            ) : (
              <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="w-4 h-4" aria-hidden="true" />Your page is complete.</p>
            )}
            <p className="mt-3 text-xs text-slate-500">The logo, board and campuses come from your school settings. Open jobs show automatically.</p>
          </Card>

          <SchoolPosts schoolId={schoolId} />

          <Card>
            <CardHeader title="About the school" description="The headline and story teachers read first." />
            <div className="space-y-4">
              <label className="block">
                <span className={labelClass}>One line about the school</span>
                <input className={`${inputClass} mt-1`} maxLength={120} value={form.tagline} onChange={(e) => set({ tagline: e.target.value })} placeholder="A CBSE day school in Pune that puts teachers first" />
                <span className="text-xs text-slate-500">{form.tagline.length}/120</span>
              </label>
              <label className="block">
                <span className={labelClass}>About</span>
                <textarea className={`${inputClass} mt-1 min-h-32`} maxLength={2000} value={form.about} onChange={(e) => set({ about: e.target.value })} placeholder="When the school started, how many students, what makes it a good place to teach." />
                <span className="text-xs text-slate-500">{form.about.length}/2000</span>
              </label>
              <label className="block">
                <span className={labelClass}>Website</span>
                <input className={`${inputClass} mt-1`} maxLength={200} inputMode="url" value={form.website} onChange={(e) => set({ website: e.target.value })} placeholder="https://www.yourschool.edu.in" />
              </label>
            </div>
          </Card>

          <Card>
            <CardHeader title="Why teach here" description="Short points and a pay note. Up to 8 points." action={form.why_join.length < 8 && (
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => set({ why_join: [...form.why_join, ''] })}><Plus className="w-4 h-4" /> Add a point</button>
            )} />
            {form.why_join.length === 0 && (
              <div className="mb-3 text-sm text-slate-500">
                <p>For example: training every term, small classes, transport for staff.</p>
                <button type="button" className={`${buttonClass('ghost', 'sm')} mt-2`} onClick={() => set({ why_join: ['Training for teachers every term', 'Small classes', 'Transport for staff'] })}>Start with these</button>
              </div>
            )}
            <ul className="space-y-2">
              {form.why_join.map((w, i) => (
                <li key={i} className="flex gap-2">
                  <input aria-label={`Point ${i + 1}`} className={inputClass} maxLength={120} value={w} onChange={(e) => set({ why_join: form.why_join.map((x, j) => (j === i ? e.target.value : x)) })} />
                  <button type="button" aria-label={`Remove point ${i + 1}`} className={buttonClass('ghost', 'sm')} onClick={() => set({ why_join: form.why_join.filter((_, j) => j !== i) })}><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
            <label className="block mt-4">
              <span className={labelClass}>About pay (optional)</span>
              <input className={`${inputClass} mt-1`} maxLength={200} value={form.salary_note} onChange={(e) => set({ salary_note: e.target.value })} placeholder="Pay as per 7th Pay Commission, PF, free schooling for teachers' children" />
            </label>
          </Card>

          <Card>
            <CardHeader title="Photos" description="Up to 4. Cropped to squares. The first one also fills the top banner." />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {form.photos.map((p, i) => (
                <div key={i} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p} alt={`Photo ${i + 1}`} className="w-full aspect-square object-cover rounded-xl border border-slate-200" />
                  <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => set({ photos: form.photos.filter((_, j) => j !== i) })} className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-white/90 border border-slate-200 text-slate-700 hover:text-rose-700">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {form.photos.length < 4 && (
                <label className="aspect-square rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center gap-1 text-sm text-slate-500 cursor-pointer hover:border-indigo-400 hover:text-indigo-700 focus-within:ring-2 focus-within:ring-indigo-500">
                  <ImagePlus className="w-6 h-6" /> Add photos
                  <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
                </label>
              )}
            </div>
            <SaveBar onSave={save} saving={saving} dirty={dirty} />
          </Card>
        </div>

        <aside aria-label="Live preview" className="min-w-0 xl:sticky xl:top-4">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Live preview (as teachers see it)</p>
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 sm:p-4 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
            <SchoolProfile view={preview} preview />
          </div>
        </aside>
      </div>
    </div>
  );
}
