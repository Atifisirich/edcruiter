'use client';

/** The teacher's own details, used to fill in later applications. */

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { inputClass } from '@/components/auth/AuthShell';
import { Card, CardHeader, SaveBar } from '@/components/admin/ui';
import GradePicker from '@/components/admin/GradePicker';
import SalaryInput from '@/components/SalaryInput';
import { experienceChoices } from '@/lib/experience';
import { OTHER_QUALIFICATION, QUALIFICATION_GROUPS, QUALIFICATION_OPTIONS } from '@/lib/qualifications';
import { BOARDS, INDIAN_SCHOOL_SUBJECTS } from '@/lib/teacherProfile';
import type { TeacherProfile } from '@/lib/teacherAccounts/types';
import { errorText, teacherApi } from './api';
import { ErrorNote, labelClass } from './parts';

const NOTICE_OPTIONS = ['Immediate', '7 days', '15 days', '30 days (1 month)', '60 days (2 months)'];

function formFrom(p: TeacherProfile) {
  const qualification = p.qualification || '';
  const listed = !qualification || QUALIFICATION_OPTIONS.includes(qualification);
  return {
    location: p.location || '',
    subjects: p.subjects || [],
    grades: p.grades || [],
    boards: p.boards || [],
    languages: (p.languages || []).join(', '),
    qualification: listed ? qualification : OTHER_QUALIFICATION,
    otherQualification: listed ? '' : qualification,
    experience_band: p.experience_band || '',
    current_employer: p.current_employer || '',
    expected_salary: p.expected_salary_monthly ? String(p.expected_salary_monthly) : '',
    notice_period: p.notice_period || '',
    about: p.about || '',
  };
}

export default function ProfileForm({ profile, onSaved }: { profile: TeacherProfile; onSaved: (p: TeacherProfile) => void }) {
  const [form, setForm] = useState(() => formFrom(profile));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await teacherApi<{ profile: TeacherProfile }>('/profile', 'PUT', {
        location: form.location.trim(),
        subjects: form.subjects,
        grades: form.grades,
        boards: form.boards,
        languages: form.languages.split(',').map((s) => s.trim()).filter(Boolean),
        qualification: (form.qualification === OTHER_QUALIFICATION ? form.otherQualification : form.qualification).trim(),
        experience_band: form.experience_band,
        current_employer: form.current_employer.trim(),
        expected_salary_monthly: form.expected_salary ? Number(form.expected_salary) : null,
        notice_period: form.notice_period,
        about: form.about.trim(),
      });
      setForm(formFrom(data.profile));
      setDirty(false);
      onSaved(data.profile);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  // Anything already saved that is not on a list stays selectable.
  const boards = [...BOARDS, ...form.boards.filter((b) => !(BOARDS as readonly string[]).includes(b))];
  const notices = form.notice_period && !NOTICE_OPTIONS.includes(form.notice_period) ? [form.notice_period, ...NOTICE_OPTIONS] : NOTICE_OPTIONS;

  return (
    <Card>
      <CardHeader title="Your profile" description="Fills in the form when you apply for a job. You can still change it there." />
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className={labelClass}>
            Where you live
            <input value={form.location} onChange={(e) => set({ location: e.target.value })} maxLength={120} className={`${inputClass} mt-1`} />
          </label>
          <label className={labelClass}>
            Current or last school
            <input value={form.current_employer} onChange={(e) => set({ current_employer: e.target.value })} maxLength={120} className={`${inputClass} mt-1`} />
          </label>
          <div>
            <label className={labelClass}>
              Highest qualification
              <select value={form.qualification} onChange={(e) => set({ qualification: e.target.value })} className={`${inputClass} mt-1`}>
                <option value="">Not set</option>
                {QUALIFICATION_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </optgroup>
                ))}
                <option value={OTHER_QUALIFICATION}>Other (type below)</option>
              </select>
            </label>
            {form.qualification === OTHER_QUALIFICATION && (
              <input
                aria-label="Your qualification"
                placeholder="Type your qualification"
                value={form.otherQualification}
                onChange={(e) => set({ otherQualification: e.target.value })}
                maxLength={120}
                className={`${inputClass} mt-2`}
              />
            )}
          </div>
          <label className={labelClass}>
            Teaching experience
            <select value={form.experience_band} onChange={(e) => set({ experience_band: e.target.value })} className={`${inputClass} mt-1`}>
              <option value="">Not set</option>
              {experienceChoices(form.experience_band).map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <SalaryInput label="Expected monthly salary" value={form.expected_salary} onChange={(v) => set({ expected_salary: v })} />
          <label className={labelClass}>
            Notice period
            <select value={form.notice_period} onChange={(e) => set({ notice_period: e.target.value })} className={`${inputClass} mt-1`}>
              <option value="">Not set</option>
              {notices.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>

        <div>
          <label className={labelClass}>
            Subjects you teach
            <select
              value=""
              onChange={(e) => { if (e.target.value && !form.subjects.includes(e.target.value)) set({ subjects: [...form.subjects, e.target.value] }); }}
              className={`${inputClass} mt-1`}
            >
              <option value="">Add a subject…</option>
              {INDIAN_SCHOOL_SUBJECTS.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.subjects.map((s) => <option key={s} value={s}>{s}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {form.subjects.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {form.subjects.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => set({ subjects: form.subjects.filter((x) => x !== s) })}
                    aria-label={`Remove ${s}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-50 border border-indigo-200 text-sm font-semibold text-indigo-800 cursor-pointer"
                  >
                    {s} <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <GradePicker label="Grades you teach" value={form.grades} onChange={(grades) => set({ grades })} />

        <fieldset>
          <legend className={labelClass}>Boards you have taught</legend>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
            {boards.map((b) => (
              <label key={b} className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.boards.includes(b)}
                  onChange={(e) => set({ boards: e.target.checked ? [...form.boards, b] : form.boards.filter((x) => x !== b) })}
                  className="w-4 h-4 accent-indigo-600"
                />
                {b}
              </label>
            ))}
          </div>
        </fieldset>

        <label className={labelClass}>
          Languages you speak
          <input value={form.languages} onChange={(e) => set({ languages: e.target.value })} placeholder="English, Hindi, Telugu" className={`${inputClass} mt-1`} />
          <span className="block mt-1 text-xs font-normal text-slate-500">Separate them with commas.</span>
        </label>

        <label className={labelClass}>
          About you
          <textarea value={form.about} onChange={(e) => set({ about: e.target.value })} rows={4} maxLength={1000} className={`${inputClass} mt-1`} />
        </label>
      </div>
      {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
      <SaveBar onSave={() => void save()} saving={saving} dirty={dirty} />
    </Card>
  );
}
