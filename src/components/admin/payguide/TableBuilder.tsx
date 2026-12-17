'use client';

import React, { useMemo, useState } from 'react';
import { Download, Plus, Table2, Trash2 } from 'lucide-react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { GRADE_GROUPS } from '@/lib/grades';
import { gradeSummary } from '@/lib/payGuide';
import type { EditRole } from '@/lib/payGuideEdit';
import { BAND_PRESETS, bandLabel, bandProblems, bandsInUse, buildTable, DEFAULT_BANDS, type Band, type JobDef } from '@/lib/payGuideBands';
import { downloadTemplate } from '@/lib/payGuideSheet';

type Row = JobDef & { id: string };
let seq = 0;
const rid = () => `row${seq++}`;

const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/**
 * Step one of the pay table: say which bands of experience the school pays by and
 * which jobs it has, then press Build table to get the empty table. Downloads the
 * same set up as an Excel template.
 */
export default function TableBuilder({
  jobs, savedBands, subjects, campusId, campusName, multiCampus, onBuild, onClose,
}: {
  /** The jobs already on this campus. */
  jobs: EditRole[];
  savedBands: Band[] | null;
  subjects: string[];
  campusId: string;
  campusName: string;
  multiCampus: boolean;
  /** The table to use: all of this campus's jobs, and the bands (saved with the guide). */
  onBuild: (campusJobs: EditRole[], bands: Band[], cleared: number) => void;
  onClose: () => void;
}) {
  const [bands, setBands] = useState<Band[]>(() => savedBands ?? bandsInUse(jobs) ?? DEFAULT_BANDS);
  const [rows, setRows] = useState<Row[]>(() => jobs.map((r) => ({ id: rid(), key: r.key, name: r.name, grades: r.grades, subjects: r.subjects })));
  const problems = useMemo(() => bandProblems(bands), [bands]);
  const named = rows.filter((r) => r.name.trim());

  const setBand = (i: number, patch: Partial<Band>) => setBands((b) => b.map((x, at) => (at === i ? { ...x, ...patch } : x)));
  const addBand = () => setBands((b) => {
    const last = b[b.length - 1];
    if (!last) return [{ from_years: 0, to_years: null }];
    // Split the open-ended last band: it now ends a year on, and a new "and above" band follows.
    if (last.to_years === null) return [...b.slice(0, -1), { ...last, to_years: last.from_years + 1 }, { from_years: last.from_years + 1, to_years: null }];
    return [...b, { from_years: last.to_years, to_years: last.to_years + 1 }];
  });
  const setRow = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

  const build = () => {
    if (problems.length || named.length === 0) return;
    const sorted = [...bands].sort((a, b) => a.from_years - b.from_years);
    const out = buildTable(jobs, named, sorted, campusId);
    onBuild(out.roles, sorted, out.cleared);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="pg-build-title">
      <div className="w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-xl">
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
          <h2 id="pg-build-title" className="text-lg font-bold text-slate-900">Build the pay table</h2>
          <p className="text-sm text-slate-500">Choose the bands of experience you pay by and the jobs at {campusName}. We make an empty table, one row for each job and one column for each band.</p>
        </div>

        <div className="space-y-6 px-5 py-5 sm:px-6">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">1. Bands of experience (years)</h3>
            <div className="flex flex-wrap gap-2">
              {BAND_PRESETS.map((p) => (
                <button key={p.id} type="button" onClick={() => setBands(p.bands)} className={buttonClass('secondary', 'sm')}>{p.label}</button>
              ))}
            </div>
            <ul className="space-y-2">
              {bands.map((b, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <label className="text-sm text-slate-600">From
                    <input type="number" min={0} max={60} step="any" value={Number.isFinite(b.from_years) ? b.from_years : ''} onChange={(e) => setBand(i, { from_years: num(e.target.value) })} className={`${inputClass} !w-20 ml-1.5 inline-block`} aria-label={`Band ${i + 1} starts at (years)`} />
                  </label>
                  {b.to_years === null ? (
                    <span className="text-sm text-slate-600">years and above</span>
                  ) : (
                    <label className="text-sm text-slate-600">to
                      <input type="number" min={0} max={60} step="any" value={Number.isFinite(b.to_years) ? b.to_years : ''} onChange={(e) => setBand(i, { to_years: num(e.target.value) })} className={`${inputClass} !w-20 ml-1.5 inline-block`} aria-label={`Band ${i + 1} ends at (years)`} /> years
                    </label>
                  )}
                  <label className="flex items-center gap-1.5 text-sm text-slate-600">
                    <input type="checkbox" checked={b.to_years === null} onChange={(e) => setBand(i, { to_years: e.target.checked ? null : (Number.isFinite(b.from_years) ? b.from_years + 1 : 1) })} /> and above
                  </label>
                  <span className="text-xs text-slate-400">{Number.isFinite(b.from_years) ? bandLabel(b) : ''}</span>
                  <button type="button" onClick={() => setBands((x) => x.filter((_, at) => at !== i))} aria-label={`Remove band ${i + 1}`} className={buttonClass('ghost', 'sm')}><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={addBand} className={buttonClass('secondary', 'sm')}><Plus className="w-4 h-4" /> Add a band</button>
            {problems.length > 0 && <ul role="alert" className="text-sm text-rose-700 space-y-0.5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">2. Jobs at {campusName}</h3>
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id} className="rounded-2xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <input value={r.name} onChange={(e) => setRow(r.id, { name: e.target.value })} placeholder="Job name, for example Primary teacher" maxLength={60} className={`${inputClass} flex-1`} aria-label="Job name" />
                    <button type="button" onClick={() => { if (!r.key || window.confirm(`Take “${r.name || 'this job'}” out of the table? It is removed from the Pay Guide when you save.`)) setRows((rs) => rs.filter((x) => x.id !== r.id)); }} aria-label={`Remove ${r.name || 'this job'} from the table`} className={buttonClass('ghost', 'sm')}><Trash2 className="w-4 h-4" /></button>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Grades">
                    {GRADE_GROUPS.map((g) => {
                      const on = g.ids.every((id) => r.grades.includes(id));
                      return (
                        <button key={g.label} type="button" aria-pressed={on} onClick={() => setRow(r.id, { grades: on ? r.grades.filter((x) => !g.ids.includes(x)) : [...new Set([...r.grades, ...g.ids])] })} className={`px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-300 text-slate-700'}`}>{g.label}</button>
                      );
                    })}
                  </div>
                  {subjects.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Subjects">
                      {subjects.map((s) => {
                        const on = r.subjects.includes(s);
                        return (
                          <button key={s} type="button" aria-pressed={on} onClick={() => setRow(r.id, { subjects: toggleIn(r.subjects, s) })} className={`px-2.5 py-1 rounded-full border text-xs cursor-pointer ${on ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-600'}`}>{s}</button>
                        );
                      })}
                    </div>
                  )}
                  <p className="text-xs text-slate-500">{gradeSummary(r.grades)} · {r.subjects.length ? r.subjects.join(', ') : 'every subject'}</p>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setRows((rs) => [...rs, { id: rid(), name: '', grades: [], subjects: [] }])} className={buttonClass('secondary', 'sm')}><Plus className="w-4 h-4" /> Add a job</button>
          </section>

          <p className="text-sm text-slate-500">
            If a job already has pay for a band that is staying the same, that pay is kept. Nothing is saved until you press “Save the Pay Guide”.
          </p>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-4 sm:px-6">
          <button
            type="button"
            disabled={problems.length > 0 || named.length === 0}
            onClick={() => downloadTemplate(named.map((r) => ({ name: r.name.trim(), grades: r.grades, subjects: r.subjects, campus: multiCampus ? campusName : undefined })), [...bands].sort((a, b) => a.from_years - b.from_years), { multiCampus })}
            className={buttonClass('secondary')}
          >
            <Download className="w-4 h-4" /> Download template (Excel)
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={buttonClass('secondary')}>Cancel</button>
            <button type="button" disabled={problems.length > 0 || named.length === 0} onClick={build} className={buttonClass('primary')}><Table2 className="w-4 h-4" /> Build table</button>
          </div>
        </div>
      </div>
    </div>
  );
}
