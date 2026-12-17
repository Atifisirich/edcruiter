/**
 * The experience bands a school pays by (0-1, 1-2, ... 6+ years), and the table
 * built from them: one row per job, one column per band. Pure, so it is tested
 * without a page. A band becomes one PayTier when the table is saved, so the
 * rest of the Pay Guide is untouched.
 */

import { GRADES } from './grades';
import { MAX_TIERS } from './payGuide';
import { blankRole, type EditRole, type EditTier } from './payGuideEdit';

export interface Band { from_years: number; to_years: number | null }

export interface BandPreset { id: string; label: string; bands: Band[] }

export const BAND_PRESETS: BandPreset[] = [
  {
    id: 'yearly',
    label: 'Every year (0-1, 1-2 ... 6+)',
    bands: [
      { from_years: 0, to_years: 1 }, { from_years: 1, to_years: 2 }, { from_years: 2, to_years: 3 }, { from_years: 3, to_years: 4 },
      { from_years: 4, to_years: 5 }, { from_years: 5, to_years: 6 }, { from_years: 6, to_years: null },
    ],
  },
  {
    id: 'three',
    label: 'Three stages (0-2, 2-5, 5+)',
    bands: [{ from_years: 0, to_years: 2 }, { from_years: 2, to_years: 5 }, { from_years: 5, to_years: null }],
  },
];

export const DEFAULT_BANDS: Band[] = BAND_PRESETS[1].bands;

const n = (v: number) => String(Math.round(v * 100) / 100);

/** "0-1 years", "6+ years". This exact text is what the importer reads back as a band. */
export function bandLabel(b: Band): string {
  return b.to_years === null ? `${n(b.from_years)}+ years` : `${n(b.from_years)}-${n(b.to_years)} years`;
}

/** What is wrong with a list of bands, in plain words. Empty means it can be used. */
export function bandProblems(bands: Band[]): string[] {
  const out: string[] = [];
  if (bands.length === 0) return ['Add at least one band of experience.'];
  if (bands.length > MAX_TIERS) out.push(`Use ${MAX_TIERS} bands or fewer.`);
  const sorted = [...bands].sort((a, b) => a.from_years - b.from_years);
  sorted.forEach((b, i) => {
    if (!Number.isFinite(b.from_years) || b.from_years < 0 || b.from_years > 60) out.push('Each band must start between 0 and 60 years.');
    else if (b.to_years !== null && (!Number.isFinite(b.to_years) || b.to_years <= b.from_years)) out.push(`The band starting at ${n(b.from_years)} years must end after it starts.`);
    else if (b.to_years === null && i < sorted.length - 1) out.push('Only the last band can be "and above".');
    if (i > 0 && b.from_years === sorted[i - 1].from_years) out.push('Two bands start at the same year.');
    else if (i > 0 && sorted[i - 1].to_years !== null && b.from_years < sorted[i - 1].to_years!) out.push('Two bands overlap. Change the years.');
  });
  if (sorted[0].from_years > 0) out.push('The first band should start at 0 years, or fresh teachers will have no row.');
  return [...new Set(out)];
}

/** Tidied bands for saving: whole numbers kept, sorted by start. Null when they are not usable. */
export function cleanBands(input: unknown): Band[] | null {
  if (!Array.isArray(input)) return null;
  const bands: Band[] = [];
  for (const b of input) {
    const from = Number((b as Band)?.from_years);
    const raw = (b as Band)?.to_years;
    const to = raw === null || raw === undefined ? null : Number(raw);
    if (!Number.isFinite(from) || (to !== null && !Number.isFinite(to))) return null;
    bands.push({ from_years: from, to_years: to });
  }
  bands.sort((a, b) => a.from_years - b.from_years);
  return bandProblems(bands).length ? null : bands;
}

export const tiersFromBands = (bands: Band[]): EditTier[] =>
  [...bands].sort((a, b) => a.from_years - b.from_years).map((b) => ({
    from: String(b.from_years), to: b.to_years === null ? '' : String(b.to_years), min: '', ideal: '', max: '', auto: true,
  }));

export const bandsOfTiers = (tiers: Pick<EditTier, 'from' | 'to'>[]): Band[] =>
  tiers.map((t) => ({ from_years: Number(t.from), to_years: t.to === '' ? null : Number(t.to) }));

/** The bands the table is using now (from the first job), or null when the jobs do not share one set. */
export function bandsInUse(roles: EditRole[]): Band[] | null {
  if (roles.length === 0) return null;
  const shape = (r: EditRole) => r.tiers.map((t) => `${t.from}-${t.to}`).join('|');
  return roles.every((r) => shape(r) === shape(roles[0])) ? bandsOfTiers(roles[0].tiers) : null;
}

export interface JobDef {
  /** Set for a job that already exists, so its grades, subjects and ids are kept. */
  key?: string;
  name: string;
  grades: string[];
  subjects: string[];
}

/**
 * The empty table: one job per definition, one level per band. A job that already
 * exists keeps its pay in every band that is the same as before; `cleared` counts
 * the filled-in amounts that no band matches any more.
 */
export function buildTable(existing: EditRole[], defs: JobDef[], bands: Band[], branch: string): { roles: EditRole[]; cleared: number } {
  const fresh = tiersFromBands(bands);
  const byKey = new Map(existing.map((r) => [r.key, r]));
  let cleared = 0;
  const roles: EditRole[] = [];
  for (const d of defs) {
    const name = d.name.replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const old = d.key ? byKey.get(d.key) : undefined;
    if (!old) {
      roles.push({ ...blankRole(branch), name, grades: d.grades, subjects: d.subjects, tiers: fresh.map((t) => ({ ...t })) });
      continue;
    }
    const match = (t: EditTier) => old.tiers.find((o) => Number(o.from) === Number(t.from) && (o.to === '' ? '' : Number(o.to)) === (t.to === '' ? '' : Number(t.to)));
    const used = new Set<EditTier>();
    const tiers = fresh.map((t) => {
      const o = match(t);
      if (!o) return { ...t };
      used.add(o);
      return { ...o, from: t.from, to: t.to };
    });
    cleared += old.tiers.filter((o) => !used.has(o) && (o.ideal || o.min || o.max)).length;
    roles.push({ ...old, name, tiers });
  }
  return { roles, cleared };
}

// ---------------------------------------------------------------------------
// Monthly or yearly on screen
// ---------------------------------------------------------------------------

/** A stored monthly figure as the admin sees it: as it is, or times 12. */
export function showAmount(monthly: string, yearly: boolean): string {
  if (!yearly || monthly.trim() === '') return monthly;
  const v = Number(monthly);
  return Number.isFinite(v) ? String(Math.round(v * 12)) : monthly;
}

/** What the admin typed back to a monthly figure. */
export function storeAmount(typed: string, yearly: boolean): string {
  if (!yearly || typed.trim() === '') return typed;
  const v = Number(typed);
  return Number.isFinite(v) ? String(Math.round(v / 12)) : typed;
}

// ---------------------------------------------------------------------------
// Grades as text for the sheet
// ---------------------------------------------------------------------------

/** Grades as the importer reads them back: "Nursery, LKG, UKG, 1-5, 8". */
export function gradesCell(grades: string[]): string {
  const ordered = GRADES.filter((g) => grades.includes(g.id));
  const parts: string[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length === 1) parts.push(String(run[0]));
    else if (run.length > 1) parts.push(`${run[0]}-${run[run.length - 1]}`);
    run = [];
  };
  for (const g of ordered) {
    if (/^\d+$/.test(g.id)) {
      const v = Number(g.id);
      if (run.length && v !== run[run.length - 1] + 1) flush();
      run.push(v);
    } else {
      flush();
      parts.push(g.label);
    }
  }
  flush();
  return parts.join(', ');
}
