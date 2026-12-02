import { parseMonthly } from './payGuide';
import { candidateState } from './candidateProgress';
import { appliedTo } from './vacancyCandidates';
import { formatMonthly, readSalaryInput } from './salary';
import type { Candidate, PublicVacancy } from './types';

/**
 * Vacancy facts that more than one page shows: when it was posted, what it
 * pays a month, how many people are wanted and how many are placed, and which
 * ones are urgent. All pure, so the rules are tested without a page.
 */

type Posted = { created_at?: string; posted_date?: string };

const DAY = 24 * 60 * 60 * 1000;

/** The date a vacancy went up. Older ones stored "Just now", so the real timestamp is used. */
export function postedAt(job: Posted): Date | null {
  for (const raw of [job.created_at, job.posted_date]) {
    if (!raw) continue;
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

/** "Posted 12 Nov 2026 · 3 days ago", or "" when there is no date. `now` is passed in so the page and the tests agree. */
export function postedLabel(job: Posted, now: number = Date.now()): string {
  const d = postedAt(job);
  if (!d) return '';
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const days = Math.floor((now - d.getTime()) / DAY);
  const ago = days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : '';
  return ago ? `Posted ${date} · ${ago}` : `Posted ${date}`;
}

/** Just the date, for tight spots such as a card corner. */
export function postedShort(job: Posted): string {
  const d = postedAt(job);
  return d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '';
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** "₹40,000 – ₹55,000 / month" from the two monthly figures. */
export function monthlyRange(min?: number | null, max?: number | null): string {
  const lo = typeof min === 'number' && min > 0 ? min : null;
  const hi = typeof max === 'number' && max > 0 ? max : null;
  if (lo && hi && lo !== hi) return `${rupees(lo)} – ${rupees(hi)} / month`;
  if (lo || hi) return formatMonthly((lo ?? hi) as number);
  return '';
}

type Pay = Pick<PublicVacancy, 'salary_range' | 'salary_min_monthly' | 'salary_max_monthly'>;

/** The two monthly figures behind a vacancy's pay: the saved ones, else read from older text such as "7.8 LPA – 9.5 LPA". */
export function salaryBounds(job: Pay): { min: number | null; max: number | null; fromText: boolean } {
  if (job.salary_min_monthly || job.salary_max_monthly) {
    return { min: job.salary_min_monthly ?? null, max: job.salary_max_monthly ?? null, fromText: false };
  }
  const text = (job.salary_range || '').trim();
  if (!text) return { min: null, max: null, fromText: false };
  const parts = text.split(/\s*(?:–|—|-|\bto\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  // "7.8 – 9.5 LPA" names the unit once, so it is shared across the range.
  const unit = text.match(/lpa|lakhs?|lacs?|per annum|p\.a|\/\s*year/i)?.[0] ?? '';
  const read = parts.map((p) => parseMonthly(unit && !/[a-z]/i.test(p.replace(/₹|rs\.?/gi, '')) ? `${p} ${unit}` : p).monthly);
  if (read.length && read.length <= 2 && read.every((n): n is number => typeof n === 'number' && n > 0)) {
    return { min: read[0], max: read[read.length - 1], fromText: true };
  }
  return { min: null, max: null, fromText: true };
}

/**
 * What a vacancy pays, always a month: the two monthly figures when they are
 * saved, else the older text converted ("7.8 LPA – 9.5 LPA" becomes
 * "₹65,000 – ₹79,167 / month"). Text that cannot be read is shown as written.
 */
export function salaryLabel(job: Pay): string {
  const { min, max } = salaryBounds(job);
  const label = monthlyRange(min, max);
  if (label) return label;
  return (job.salary_range || '').trim() || 'Not stated';
}

/** How many people the vacancy wants. Older vacancies did not ask, which meant one. */
export function openingsOf(job: Pick<PublicVacancy, 'openings'>): number {
  const n = job.openings;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 500) : 1;
}

/**
 * Reads the pay, openings and urgent flag from a request body, for both the
 * create and the edit routes. Salary is a monthly figure; a yearly or lakh
 * figure is refused with the reason, the same way a teacher's salary is.
 */
export function readVacancyPay(body: Record<string, unknown>):
  | { ok: true; patch: Partial<Pick<PublicVacancy, 'openings' | 'salary_min_monthly' | 'salary_max_monthly' | 'salary_range' | 'is_urgent'>> }
  | { ok: false; error: string } {
  const patch: Partial<Pick<PublicVacancy, 'openings' | 'salary_min_monthly' | 'salary_max_monthly' | 'salary_range' | 'is_urgent'>> = {};

  if (body.openings !== undefined) {
    const n = Number(body.openings);
    if (!Number.isInteger(n) || n < 1 || n > 500) return { ok: false, error: 'Openings must be a whole number from 1 to 500.' };
    patch.openings = n;
  }
  if (typeof body.is_urgent === 'boolean') patch.is_urgent = body.is_urgent;

  const hasMin = body.salary_min_monthly !== undefined;
  const hasMax = body.salary_max_monthly !== undefined;
  if (hasMin || hasMax) {
    const lo = readSalaryInput(body.salary_min_monthly, 'Lowest salary');
    if (!lo.ok) return lo;
    const hi = readSalaryInput(body.salary_max_monthly, 'Highest salary');
    if (!hi.ok) return hi;
    if (lo.monthly && hi.monthly && hi.monthly < lo.monthly) return { ok: false, error: 'The highest salary cannot be below the lowest.' };
    patch.salary_min_monthly = lo.monthly ?? undefined;
    patch.salary_max_monthly = hi.monthly ?? undefined;
    patch.salary_range = monthlyRange(lo.monthly, hi.monthly);
  }
  return { ok: true, patch };
}

type Counted = Pick<PublicVacancy, 'id' | 'subject' | 'segment' | 'target_branch_id' | 'openings' | 'status' | 'branch' | 'is_urgent'>;

/** People placed in this vacancy: candidates who applied to it and were selected. */
export function filledCount(job: Counted, candidates: Candidate[]): number {
  return candidates.filter((c) => appliedTo(c, job) && candidateState(c).tab === 'selected').length;
}

export interface BranchOpeningRow {
  key: string;
  branch: string;
  vacancies: number;
  openings: number;
  filled: number;
  /** Places still to fill, on vacancies that are open. */
  stillOpen: number;
  urgent: number;
}

/**
 * Openings against placements, campus by campus. A vacancy places at most as
 * many people as it has openings, so an over-selected vacancy never shows
 * more filled than wanted. A closed vacancy keeps what it filled but has
 * nothing left to fill.
 */
export function branchOpenings(jobs: Counted[], candidates: Candidate[]): BranchOpeningRow[] {
  const rows = new Map<string, BranchOpeningRow>();
  for (const job of jobs) {
    const branch = (job.branch || '').trim() || 'No campus set';
    const key = job.target_branch_id || branch.toLowerCase();
    const row = rows.get(key) ?? { key, branch, vacancies: 0, openings: 0, filled: 0, stillOpen: 0, urgent: 0 };
    const want = openingsOf(job);
    const filled = Math.min(filledCount(job, candidates), want);
    const open = job.status !== 'closed';
    row.vacancies += 1;
    row.openings += want;
    row.filled += filled;
    if (open) {
      row.stillOpen += want - filled;
      if (job.is_urgent && want - filled > 0) row.urgent += 1;
    }
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.stillOpen - a.stillOpen || a.branch.localeCompare(b.branch));
}

export interface UrgentOpening {
  job: PublicVacancy;
  wanted: number;
  filled: number;
  left: number;
  applicants: number;
  ready: number;
}

/** Open, urgent vacancies that still have places to fill, longest waiting first. */
export function urgentOpenings(jobs: PublicVacancy[], candidates: Candidate[]): UrgentOpening[] {
  const out: UrgentOpening[] = [];
  for (const job of jobs) {
    if (!job.is_urgent || job.status === 'closed') continue;
    const wanted = openingsOf(job);
    const filled = Math.min(filledCount(job, candidates), wanted);
    if (wanted - filled <= 0) continue;
    const people = candidates.filter((c) => appliedTo(c, job));
    out.push({
      job,
      wanted,
      filled,
      left: wanted - filled,
      applicants: people.length,
      ready: people.filter((c) => candidateState(c).tab === 'ready').length,
    });
  }
  return out.sort((a, b) => (postedAt(a.job)?.getTime() ?? 0) - (postedAt(b.job)?.getTime() ?? 0));
}

/** A vacancy as the API returns it: pay always in months, even when it was saved as "7.8 LPA". */
export function withMonthlySalary<T extends PublicVacancy>(job: T): T {
  const { min, max } = salaryBounds(job);
  const label = monthlyRange(min, max);
  if (!label) return job;
  return { ...job, salary_range: label, ...(min ? { salary_min_monthly: min } : {}), ...(max ? { salary_max_monthly: max } : {}) };
}
