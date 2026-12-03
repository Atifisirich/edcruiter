'use client';

/**
 * The teacher's profile page editor: photo, headline, work history,
 * education, certificates, skills, demo video, who can see it, and "open to
 * work". Subjects, grades, boards and "about you" come from the profile form.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Camera, Copy, ExternalLink, FileUp, Loader2, Plus, Trash2 } from 'lucide-react';
import { inputClass } from '@/components/auth/AuthShell';
import { Badge, buttonClass, Card, CardHeader, SaveBar } from '@/components/admin/ui';
import { LIMITS, VISIBILITIES, type Certificate, type Job, type Study, type TeacherPage } from '@/lib/network/page';
import { errorText, teacherApi } from './api';
import { ErrorNote, labelClass, OkNote } from './parts';

type Editor = { page: TeacherPage; completeness: { percent: number; next: string[] }; badges: { id: string; label: string }[] };
type Suggestion = Pick<TeacherPage, 'headline' | 'experience' | 'education' | 'certificates' | 'skills'>;

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const blankJob = (): Job => ({ id: newId(), school: '', role: '', city: '', start: '', end: '', current: false, about: '' });
const blankStudy = (): Study => ({ id: newId(), degree: '', institution: '', year: '', score: '' });
const blankCert = (): Certificate => ({ id: newId(), name: '', issuer: '', year: '', score: '' });

/** A square JPEG of the middle of the picture, 320 px, as a data URL. */
export function squarePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Your browser could not read this picture.'));
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This picture could not be opened. Choose a JPG or PNG.')); };
    img.src = url;
  });
}

function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('Your CV could not be read.'));
    reader.readAsDataURL(file);
  });
}

export default function PageEditor() {
  const [data, setData] = useState<Editor | null>(null);
  const [form, setForm] = useState<TeacherPage | null>(null);
  const [skills, setSkills] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);
  const cvInput = useRef<HTMLInputElement>(null);

  const take = useCallback((d: Editor) => {
    setData(d);
    setForm(d.page);
    setSkills(d.page.skills.join(', '));
    setDirty(false);
  }, []);

  useEffect(() => {
    teacherApi<Editor>('/page').then(take).catch((e) => setError(errorText(e)));
  }, [take]);

  if (!form || !data) {
    return (
      <Card>
        <CardHeader title="Your profile page" />
        {error ? <ErrorNote>{error}</ErrorNote> : <div className="h-24 rounded-xl bg-slate-100 animate-pulse" aria-label="Loading your page" />}
      </Card>
    );
  }

  const set = (patch: Partial<TeacherPage>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setDirty(true);
    setNote('');
  };
  const edit = <T extends { id: string }>(key: 'experience' | 'education' | 'certificates', id: string, patch: Partial<T>) =>
    set({ [key]: (form[key] as unknown as T[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) } as Partial<TeacherPage>);
  const drop = (key: 'experience' | 'education' | 'certificates', id: string) =>
    set({ [key]: (form[key] as { id: string }[]).filter((x) => x.id !== id) } as Partial<TeacherPage>);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const d = await teacherApi<Editor>('/page', 'PUT', {
        handle: form.handle,
        visibility: form.visibility,
        open_to_work: form.open_to_work,
        headline: form.headline,
        photo: form.photo,
        demo_video_url: form.demo_video_url,
        experience: form.experience,
        education: form.education,
        certificates: form.certificates,
        skills,
      });
      take(d);
      setNote('Saved.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      set({ photo: await squarePhoto(file) });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const readCv = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError('');
    setNote('');
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF of your CV under 5 MB.');
      const { suggestion } = await teacherApi<{ suggestion: Suggestion }>('/page/cv', 'POST', { file: await fileBase64(file) });
      // Only fill what is empty: never overwrite what the teacher already wrote.
      const patch: Partial<TeacherPage> = {};
      if (!form.headline && suggestion.headline) patch.headline = suggestion.headline;
      if (form.experience.length === 0) patch.experience = suggestion.experience;
      if (form.education.length === 0) patch.education = suggestion.education;
      if (form.certificates.length === 0) patch.certificates = suggestion.certificates;
      if (!skills.trim() && suggestion.skills.length) setSkills(suggestion.skills.join(', '));
      set(patch);
      setNote('We filled in the empty parts from your CV. Check everything, correct anything wrong, then save.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReading(false);
      if (cvInput.current) cvInput.current.value = '';
    }
  };

  const pageUrl = typeof window === 'undefined' ? `/t/${data.page.handle}` : `${window.location.origin}/t/${data.page.handle}`;
  const { percent, next } = data.completeness;

  return (
    <Card>
      <CardHeader
        title="Your profile page"
        description="Your teaching profile that schools can see. Your email and phone number are never shown on it."
        action={
          <Link href={`/t/${data.page.handle}`} target="_blank" className={buttonClass('secondary', 'sm')}>
            <ExternalLink className="w-3.5 h-3.5" /> View my page
          </Link>
        }
      />
      <div className="space-y-6">
        {/* How complete */}
        <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold text-indigo-900">Your page is {percent}% complete</p>
            {data.badges.length > 0 && (
              <div className="flex flex-wrap gap-1.5">{data.badges.map((b) => <Badge key={b.id} tone="emerald">{b.label}</Badge>)}</div>
            )}
          </div>
          <div className="mt-2 h-2 rounded-full bg-white overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="How complete your page is">
            <div className="h-full bg-indigo-600 rounded-full transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
          {next.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-indigo-900 list-disc pl-5">
              {next.slice(0, 3).map((t) => <li key={t}>{t}</li>)}
            </ul>
          )}
        </div>

        {/* Who can see it */}
        <fieldset>
          <legend className={labelClass}>Who can see your page</legend>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
            {VISIBILITIES.map((v) => (
              <label key={v.id} className={`p-3 rounded-xl border cursor-pointer ${form.visibility === v.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}>
                <span className="flex items-center gap-2 font-semibold text-slate-900 text-sm">
                  <input type="radio" name="visibility" checked={form.visibility === v.id} onChange={() => set({ visibility: v.id })} className="accent-indigo-600" />
                  {v.label}
                </span>
                <span className="block mt-1 text-xs text-slate-500">{v.help}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer">
          <input type="checkbox" checked={form.open_to_work} onChange={(e) => set({ open_to_work: e.target.checked })} className="mt-1 w-4 h-4 accent-emerald-600" />
          <span>
            <span className="block font-semibold text-slate-900 text-sm">Open to work</span>
            <span className="block text-xs text-slate-500">Shows schools that you are looking for a new job.</span>
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className={labelClass}>
            Page address
            <div className="mt-1 flex items-center gap-2">
              <span className="text-sm text-slate-500 shrink-0">/t/</span>
              <input value={form.handle} onChange={(e) => set({ handle: e.target.value.toLowerCase() })} maxLength={40} className={inputClass} />
            </div>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(pageUrl).then(() => setNote('Link copied.'))}
              className={buttonClass('secondary', 'sm')}
            >
              <Copy className="w-3.5 h-3.5" /> Copy link
            </button>
          </div>
        </div>

        {/* Photo and headline */}
        <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
          <div className="w-24 h-24 rounded-full bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
            {form.photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={form.photo} alt="Your photo" className="w-full h-full object-cover" />
              : <Camera className="w-8 h-8 text-slate-400" aria-hidden />}
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
            <button type="button" onClick={() => photoInput.current?.click()} className={buttonClass('secondary', 'sm')}>
              <Camera className="w-3.5 h-3.5" /> {form.photo ? 'Change photo' : 'Add photo'}
            </button>
            {form.photo && <button type="button" onClick={() => set({ photo: '' })} className={buttonClass('secondary', 'sm')}>Remove photo</button>}
          </div>
        </div>

        <label className={labelClass}>
          Headline
          <input
            value={form.headline}
            onChange={(e) => set({ headline: e.target.value })}
            maxLength={LIMITS.headline}
            placeholder="Maths teacher, CBSE, grades 6–10, 8 years"
            className={`${inputClass} mt-1`}
          />
        </label>

        <div className="p-4 rounded-xl border border-dashed border-slate-300 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-slate-900 text-sm">Fill in from your CV</p>
            <p className="text-xs text-slate-500">Upload a PDF. We fill in only what is empty; you check it before saving.</p>
          </div>
          <input ref={cvInput} type="file" accept="application/pdf" className="hidden" onChange={(e) => void readCv(e.target.files?.[0])} />
          <button type="button" onClick={() => cvInput.current?.click()} disabled={reading} className={buttonClass('secondary', 'sm')}>
            {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />} {reading ? 'Reading your CV…' : 'Upload CV'}
          </button>
        </div>

        {/* Work history */}
        <Section title="Where you have taught" onAdd={form.experience.length < LIMITS.jobs ? () => set({ experience: [...form.experience, blankJob()] }) : undefined} addLabel="Add a job">
          {form.experience.map((j) => (
            <Row key={j.id} onRemove={() => drop('experience', j.id)} label={j.school || 'this job'}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="School" value={j.school} max={120} onChange={(v) => edit<Job>('experience', j.id, { school: v })} />
                <Field label="Role" value={j.role} max={80} placeholder="TGT Maths" onChange={(v) => edit<Job>('experience', j.id, { role: v })} />
                <Field label="City" value={j.city} max={60} onChange={(v) => edit<Job>('experience', j.id, { city: v })} />
                <label className={labelClass}>
                  From
                  <input type="month" value={j.start} onChange={(e) => edit<Job>('experience', j.id, { start: e.target.value })} className={`${inputClass} mt-1`} />
                </label>
                <label className={labelClass}>
                  To
                  <input type="month" value={j.end} disabled={j.current} onChange={(e) => edit<Job>('experience', j.id, { end: e.target.value })} className={`${inputClass} mt-1 disabled:opacity-50`} />
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-700 sm:mt-6 cursor-pointer">
                  <input type="checkbox" checked={j.current} onChange={(e) => edit<Job>('experience', j.id, { current: e.target.checked, end: '' })} className="w-4 h-4 accent-indigo-600" />
                  I work here now
                </label>
              </div>
              <label className={`${labelClass} mt-3`}>
                What you did
                <textarea value={j.about} onChange={(e) => edit<Job>('experience', j.id, { about: e.target.value })} rows={2} maxLength={LIMITS.about} className={`${inputClass} mt-1`} />
              </label>
            </Row>
          ))}
        </Section>

        <Section title="Education" onAdd={form.education.length < LIMITS.studies ? () => set({ education: [...form.education, blankStudy()] }) : undefined} addLabel="Add a qualification">
          {form.education.map((s) => (
            <Row key={s.id} onRemove={() => drop('education', s.id)} label={s.degree || 'this qualification'}>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <Field label="Degree" value={s.degree} max={100} placeholder="B.Ed" onChange={(v) => edit<Study>('education', s.id, { degree: v })} />
                <Field label="College or university" value={s.institution} max={120} onChange={(v) => edit<Study>('education', s.id, { institution: v })} />
                <Field label="Year" value={s.year} max={4} placeholder="2018" onChange={(v) => edit<Study>('education', s.id, { year: v.replace(/\D/g, '') })} />
                <Field label="Score" value={s.score} max={30} placeholder="72%" onChange={(v) => edit<Study>('education', s.id, { score: v })} />
              </div>
            </Row>
          ))}
        </Section>

        <Section title="Certificates" hint="CTET, TET, Cambridge, Google Educator and others." onAdd={form.certificates.length < LIMITS.certificates ? () => set({ certificates: [...form.certificates, blankCert()] }) : undefined} addLabel="Add a certificate">
          {form.certificates.map((c) => (
            <Row key={c.id} onRemove={() => drop('certificates', c.id)} label={c.name || 'this certificate'}>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <Field label="Name" value={c.name} max={100} placeholder="CTET Paper II" onChange={(v) => edit<Certificate>('certificates', c.id, { name: v })} />
                <Field label="Given by" value={c.issuer} max={100} placeholder="CBSE" onChange={(v) => edit<Certificate>('certificates', c.id, { issuer: v })} />
                <Field label="Year" value={c.year} max={4} onChange={(v) => edit<Certificate>('certificates', c.id, { year: v.replace(/\D/g, '') })} />
                <Field label="Score" value={c.score} max={30} onChange={(v) => edit<Certificate>('certificates', c.id, { score: v })} />
              </div>
            </Row>
          ))}
        </Section>

        <label className={labelClass}>
          Skills
          <input value={skills} onChange={(e) => { setSkills(e.target.value); setDirty(true); setNote(''); }} placeholder="Activity-based learning, Smart boards, Phonics" className={`${inputClass} mt-1`} />
          <span className="block mt-1 text-xs font-normal text-slate-500">Separate them with commas. Up to {LIMITS.skills}.</span>
        </label>

        <label className={labelClass}>
          Demo lesson video
          <input value={form.demo_video_url} onChange={(e) => set({ demo_video_url: e.target.value })} placeholder="https://youtu.be/…" className={`${inputClass} mt-1`} />
          <span className="block mt-1 text-xs font-normal text-slate-500">A link to a 2–5 minute lesson on YouTube (can be unlisted), Google Drive (shared with anyone with the link) or Vimeo.</span>
        </label>
      </div>
      <div className="mt-4 space-y-2">
        <ErrorNote>{error}</ErrorNote>
        <OkNote>{note}</OkNote>
      </div>
      <SaveBar onSave={() => void save()} saving={saving} dirty={dirty} />
    </Card>
  );
}

function Section({ title, hint, onAdd, addLabel, children }: { title: string; hint?: string; onAdd?: () => void; addLabel: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">{title}</h3>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
        {onAdd && <button type="button" onClick={onAdd} className={buttonClass('secondary', 'sm')}><Plus className="w-3.5 h-3.5" /> {addLabel}</button>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, onRemove, children }: { label: string; onRemove: () => void; children: React.ReactNode }) {
  return (
    <div className="relative p-4 pr-12 rounded-xl border border-slate-200 bg-slate-50/50">
      {children}
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer">
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  );
}

function Field({ label, value, max, placeholder, onChange }: { label: string; value: string; max: number; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <label className={labelClass}>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} placeholder={placeholder} className={`${inputClass} mt-1`} />
    </label>
  );
}
