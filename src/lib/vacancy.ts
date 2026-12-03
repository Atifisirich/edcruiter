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

/** Someone still on a lead list is not a candidate yet, so no vacancy counts them. */
const onLeadList = (c: Pick<Candidate, 'lead'>) => !!c.lead && c.lead.status !== 'moved';

/** Candidates linked to this vacancy, leaving out people still on a lead list. */
export function applicantsOf(job: Counted, candidates: Candidate[]): Candidate[] {
  return candidates.filter((c) => !onLeadList(c) && appliedTo(c, job));
}

/** People placed in this vacancy: candidates who applied to it and actually joined. Not capped; callers cap at the openings. */
export function filledCount(job: Counted, candidates: Candidate[]): number {
  return applicantsOf(job, candidates).filter((c) => !!c.joined_at).length;
}

/** Labels for the reasons a teacher gives for saying no. Kept here so the report never depends on the offer page. */
export const DECLINE_REASON_LABEL: Record<string, string> = {
  salary: 'Salary',
  location: 'Location',
  other_offer: 'Took another offer',
  timing: 'Timing',
  personal: 'Personal reasons',
  role_fit: 'Role not a fit',
  other: 'Other',
  none: 'No reason given',
};

export const declineReasonLabel = (key: string) => DECLINE_REASON_LABEL[key] ?? key.replace(/_/g, ' ');

/** The numbers in the funnel, in the order they show. */
export interface FunnelCounts {
  openings: number;
  applied: number;
  inTest: number;
  shortlisted: number;
  selected: number;
  offerSent: number;
  offerAccepted: number;
  declined: number;
  rejected: number;
  notResponding: number;
  joined: number;
  notJoined: number;
  /** Joined, capped at the openings. */
  filled: number;
  /** Openings minus filled, on open vacancies only. */
  stillOpen: number;
  /** Selected and neither joined nor marked as not joining. */
  waitingToJoin: number;
  /** Why candidates said no: reason key to count. A decline with no reason is "none". */
  declineReasons: Record<string, number>;
}

export interface VacancyFunnel extends FunnelCounts {
  jobId: string;
  title: string;
  branch: string;
  closed: boolean;
}

export interface CampusFunnel extends FunnelCounts {
  key: string;
  branch: string;
  vacancies: number;
  /** Open, urgent vacancies on this campus that still have places to fill. */
  urgent: number;
}

const emptyCounts = (): FunnelCounts => ({
  openings: 0, applied: 0, inTest: 0, shortlisted: 0, selected: 0, offerSent: 0, offerAccepted: 0,
  declined: 0, rejected: 0, notResponding: 0, joined: 0, notJoined: 0, filled: 0, stillOpen: 0, waitingToJoin: 0, declineReasons: {},
});

/** Which funnel columns one candidate falls into. Each column counts a person at most once. */
export function funnelFlags(c: Candidate) {
  const declined = !!c.rejected_by_candidate_at;
  const rejected = !declined && (!!c.rejected_by_school_at || c.status === 'rejected');
  const notResponding = !!c.not_responding;
  const selected = !declined && !rejected && (!!c.selected_at || c.status === 'hired');
  const joined = !!c.joined_at;
  const notJoined = !joined && !!c.not_joined_at;
  const closed = declined || rejected || notResponding || selected || joined || notJoined;
  const tab = candidateState(c).tab;
  return {
    inTest: !closed && tab === 'in_progress',
    shortlisted: !closed && c.shortlist_status === 'shortlisted',
    selected,
    offerSent: !!c.offer_letter_sent_at,
    offerAccepted: !!c.offer_accepted_at,
    declined,
    rejected,
    notResponding,
    joined,
    notJoined,
    waitingToJoin: selected && !joined && !notJoined,
  };
}

const COUNT_KEYS = (Object.keys(emptyCounts()) as (keyof FunnelCounts)[]).filter(
  (k): k is Exclude<keyof FunnelCounts, 'declineReasons'> => k !== 'declineReasons',
);

function addCounts(into: FunnelCounts, from: FunnelCounts) {
  for (const k of COUNT_KEYS) into[k] += from[k];
  for (const [k, n] of Object.entries(from.declineReasons)) into.declineReasons[k] = (into.declineReasons[k] ?? 0) + n;
}

/** The whole funnel for one vacancy, from applied to joined. */
export function vacancyFunnel(job: Counted & Pick<PublicVacancy, 'title'>, candidates: Candidate[]): VacancyFunnel {
  const out = emptyCounts();
  const people = applicantsOf(job, candidates);
  out.openings = openingsOf(job);
  out.applied = people.length;
  for (const c of people) {
    const f = funnelFlags(c);
    if (f.inTest) out.inTest += 1;
    if (f.shortlisted) out.shortlisted += 1;
    if (f.selected) out.selected += 1;
    if (f.offerSent) out.offerSent += 1;
    if (f.offerAccepted) out.offerAccepted += 1;
    if (f.declined) {
      out.declined += 1;
      const key = (c.rejected_by_candidate_reason_key || '').trim() || 'none';
      out.declineReasons[key] = (out.declineReasons[key] ?? 0) + 1;
    }
    if (f.rejected) out.rejected += 1;
    if (f.notResponding) out.notResponding += 1;
    if (f.joined) out.joined += 1;
    if (f.notJoined) out.notJoined += 1;
    if (f.waitingToJoin) out.waitingToJoin += 1;
  }
  const closed = job.status === 'closed';
  out.filled = Math.min(out.joined, out.openings);
  out.stillOpen = closed ? 0 : out.openings - out.filled;
  return { ...out, jobId: job.id, title: job.title || job.subject || 'Vacancy', branch: (job.branch || '').trim() || 'No campus set', closed };
}

/** The funnel added up campus by campus, campuses with the most places still open first. */
export function campusFunnel(jobs: (Counted & Pick<PublicVacancy, 'title'>)[], candidates: Candidate[]): CampusFunnel[] {
  const rows = new Map<string, CampusFunnel>();
  for (const job of jobs) {
    const branch = (job.branch || '').trim() || 'No campus set';
    const key = job.target_branch_id || branch.toLowerCase();
    const row = rows.get(key) ?? { ...emptyCounts(), key, branch, vacancies: 0, urgent: 0 };
    const f = vacancyFunnel(job, candidates);
    addCounts(row, f);
    row.vacancies += 1;
    if (!f.closed && job.is_urgent && f.stillOpen > 0) row.urgent += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.stillOpen - a.stillOpen || a.branch.localeCompare(b.branch));
}

/** All rows added together, for the total line. */
export function funnelTotal(rows: FunnelCounts[]): FunnelCounts {
  const out = emptyCounts();
  for (const r of rows) addCounts(out, r);
  return out;
}

/** "Salary 3, Location 1", most common first. */
export function declineSummary(reasons: Record<string, number>): string {
  return Object.entries(reasons)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, n]) => `${declineReasonLabel(k)} ${n}`)
    .join(', ');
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
 * Openings against people who joined, campus by campus. A vacancy fills at
 * most as many places as it has openings, so an over-filled vacancy never
 * shows more filled than wanted. A closed vacancy keeps what it filled but
 * has nothing left to fill.
 */
export function branchOpenings(jobs: Counted[], candidates: Candidate[]): BranchOpeningRow[] {
  return campusFunnel(jobs.map((j) => ({ ...j, title: '' })), candidates).map((r) => ({
    key: r.key, branch: r.branch, vacancies: r.vacancies, openings: r.openings, filled: r.filled, stillOpen: r.stillOpen, urgent: r.urgent,
  }));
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
    const people = applicantsOf(job, candidates);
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
