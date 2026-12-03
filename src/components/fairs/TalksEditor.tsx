'use client';

import React from 'react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { labelClass } from '@/components/teacherAccounts/parts';
import type { Fair, Talk } from '@/lib/fairs/types';

type TalkRow = Talk & { date?: string; time?: string };

/** Talks keep their time as ISO; the boxes show India date and time. */
export default function TalksEditor({ value, onChange, fair, title = 'Talks run by Edcruiter or sponsors' }: {
  value: TalkRow[]; onChange: (v: TalkRow[]) => void; fair: Pick<Fair, 'starts_on' | 'day_start'>; title?: string;
}) {
  const local = (t: TalkRow) => {
    if (t.date !== undefined) return { date: t.date ?? '', time: t.time ?? '' };
    const d = t.starts_at ? new Date(Date.parse(t.starts_at) + 330 * 60_000).toISOString() : '';
    return { date: d.slice(0, 10), time: d.slice(11, 16) };
  };
  const setOne = (i: number, patch: Partial<TalkRow>) => onChange(value.map((t, n) => (n === i ? { ...t, ...local(t), ...patch } : t)));
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-slate-900">{title}</legend>
      {value.map((t, i) => (
        <div key={i} className="p-3 rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <label className={`${labelClass} col-span-2`}>Title<input value={t.title} onChange={(e) => setOne(i, { title: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Day<input type="date" value={local(t).date} onChange={(e) => setOne(i, { date: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Time<input type="time" value={local(t).time} onChange={(e) => setOne(i, { time: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className={labelClass}>Minutes<input type="number" min={10} value={t.minutes} onChange={(e) => setOne(i, { minutes: Number(e.target.value) })} className={`${inputClass} mt-1`} /></label>
          <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove</button>
          <label className={`${labelClass} col-span-2 sm:col-span-6`}>Meeting or stream link<input value={t.link} placeholder="https://" onChange={(e) => setOne(i, { link: e.target.value })} className={`${inputClass} mt-1`} /></label>
        </div>
      ))}
      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => onChange([...value, { id: '', title: '', starts_at: '', minutes: 30, link: '', date: fair.starts_on, time: fair.day_start }])}>Add talk</button>
    </fieldset>
  );
}
