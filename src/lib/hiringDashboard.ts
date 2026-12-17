/**
 * The numbers behind the Overview and Reports charts: headline cards, the
 * stage-by-stage hiring funnel with drop-off, where candidates came from, which
 * subjects, vacancies and campuses they applied for, and applications per week.
 * Pure: the caller passes candidates and vacancies in.
 */

import type { Candidate, PublicVacancy } from './types';
import { candidateState, TEST_STAGE_COUNT } from './candidateProgress';
import { openingsOf } from './vacancy';
import type { ReportRange } from './managementReport';

export const DASHBOARD_RANGE_DAYS: Record<ReportRange, number | null> = { '7': 7, '30': 30, '90': 90, all: null };

const DAY_MS = 86_400_000;

export const SOURCE_LABEL: Record<string, string> = {
  applied_online: 'Applied online',
  added_by_school: 'Added by the school',
  lead_screening: 'AI screening call',
  hiring_fair: 'Hiring fair',
  meta_ads: 'Facebook and Instagram ads',
  google_ads: 'Google ads',
  job_portal: 'Job portal',
  referral: 'Referral',
  other: 'Other',
};

export interface Headline {
  openVacancies: number;
  /** Places still to fill across open vacancies. */
  openPlaces: number;
  inPipeline: number;
  shortlisted: number;
  offers: number;
  joined: number;
  /** Whole days from applying to joining, averaged. Null when nobody joined. */
  avgDaysToHire: number | null;
}

export interface FunnelStep {
  key: string;
  label: string;
  count: number;
  /** Of everyone who applied. */
  percentOfApplied: number;
  /** How many were lost since the step before, as a percent of that step. Null for the first step. */
  dropOffPercent: number | null;
}

export interface BreakdownRow {
  key: string;
  label: string;
  count: number;
  /** Of the total, 0 to 100. */
  percent: number;
  /** Where the row links to, when it has a page. */
  href?: string;
}

export interface TrendPoint {
  /** ISO date of the Monday the week starts. */
  weekStart: string;
  label: string;
  count: number;
}

export interface HiringDashboard {
  total: number;
  headline: Headline;
  funnel: FunnelStep[];
  bySource: BreakdownRow[];
  bySubject: BreakdownRow[];
  byVacancy: BreakdownRow[];
  byCampus: BreakdownRow[];
  trend: TrendPoint[];
}

const time = (iso?: string): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
};

/** Candidates who applied inside the period. Leads who are not candidates yet are left out. */
export function candidatesInRange(candidates: Candidate[], range: ReportRange, now: Date = new Date()): Candidate[] {
  const days = DASHBOARD_RANGE_DAYS[range];
  const since = days ? now.getTime() - days * DAY_MS : null;
  return candidates.filter((c) => {
    if (c.lead && c.lead.status !== 'moved') return false;
    if (since === null) return true;
    const t = time(c.created_at);
    return t !== null && t >= since;
  });
}

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

/** The furthest steps one candidate has reached. A later step always implies the earlier ones. */
export function reachedSteps(c: Candidate) {
  const joined = !!c.joined_at;
  const selected = joined || !!c.selected_at || c.status === 'hired';
  const offer = !!c.offer_letter_sent_at || joined;
  const shortlisted = selected || c.shortlist_status === 'shortlisted' || !!c.shortlisted_direct;
  const state = candidateState(c);
  const testDone = shortlisted || state.stagesDone >= TEST_STAGE_COUNT;
  return { applied: true, testDone, shortlisted, selected, offer, joined };
}

export function buildFunnel(candidates: Candidate[]): FunnelStep[] {
  const counts = { applied: 0, testDone: 0, shortlisted: 0, selected: 0, offer: 0, joined: 0 };
  for (const c of candidates) {
    const r = reachedSteps(c);
    if (r.applied) counts.applied += 1;
    if (r.testDone) counts.testDone += 1;
    if (r.shortlisted) counts.shortlisted += 1;
    if (r.selected) counts.selected += 1;
    if (r.offer) counts.offer += 1;
    if (r.joined) counts.joined += 1;
  }
  const steps: { key: keyof typeof counts; label: string }[] = [
    { key: 'applied', label: 'Applied' },
    { key: 'testDone', label: 'Finished the test' },
    { key: 'shortlisted', label: 'Shortlisted' },
    { key: 'selected', label: 'Selected' },
    { key: 'offer', label: 'Offer sent' },
    { key: 'joined', label: 'Joined' },
  ];
  return steps.map((s, i) => {
    const count = counts[s.key];
    const prev = i === 0 ? null : counts[steps[i - 1].key];
    return {
      key: s.key,
      label: s.label,
      count,
      percentOfApplied: pct(count, counts.applied),
      dropOffPercent: prev === null ? null : prev > 0 ? Math.max(0, Math.round(((prev - count) / prev) * 100)) : 0,
    };
  });
}

export function averageDaysToHire(candidates: Candidate[]): number | null {
  const days: number[] = [];
  for (const c of candidates) {
    const start = time(c.created_at);
    const end = time(c.joined_at) ?? null;
    if (start === null || end === null || end < start) continue;
    days.push((end - start) / DAY_MS);
  }
  if (days.length === 0) return null;
  return Math.round(days.reduce((a, b) => a + b, 0) / days.length);
}

/** Counts by a label, biggest first, the tail folded into "Other" past `limit` rows. */
export function breakdown(labels: { key: string; label: string; href?: string }[], limit = 6): BreakdownRow[] {
  const map = new Map<string, { label: string; count: number; href?: string }>();
  for (const l of labels) {
    const row = map.get(l.key) ?? { label: l.label, count: 0, href: l.href };
    row.count += 1;
    map.set(l.key, row);
  }
  const total = labels.length;
  const sorted = [...map.entries()]
    .map(([key, v]) => ({ key, label: v.label, count: v.count, href: v.href }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  let rows = sorted;
  if (sorted.length > limit) {
    const rest = sorted.slice(limit - 1);
    rows = [...sorted.slice(0, limit - 1), { key: '__rest', label: `${rest.length} others`, count: rest.reduce((n, r) => n + r.count, 0), href: undefined }];
  }
  return rows.map((r) => ({ ...r, percent: pct(r.count, total) }));
}

const mondayOf = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  const back = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - back);
  return d.getTime();
};

const localDateKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Applications per week, oldest first, with empty weeks kept so the line is honest. */
export function weeklyTrend(candidates: Candidate[], range: ReportRange, now: Date = new Date()): TrendPoint[] {
  const thisWeek = mondayOf(now.getTime());
  const times = candidates.map((c) => time(c.created_at)).filter((t): t is number => t !== null);
  const days = DASHBOARD_RANGE_DAYS[range];
  let weeks: number;
  if (days) weeks = Math.max(4, Math.ceil(days / 7) + 1);
  else {
    const first = times.length ? mondayOf(Math.min(...times)) : thisWeek;
    weeks = Math.min(26, Math.max(4, Math.round((thisWeek - first) / (7 * DAY_MS)) + 1));
  }
  const buckets = new Map<string, number>();
  const points: TrendPoint[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(thisWeek);
    d.setDate(d.getDate() - i * 7);
    const key = localDateKey(d.getTime());
    buckets.set(key, 0);
    points.push({ weekStart: key, label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), count: 0 });
  }
  for (const t of times) {
    const key = localDateKey(mondayOf(t));
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return points.map((p) => ({ ...p, count: buckets.get(p.weekStart) ?? 0 }));
}

export function buildHiringDashboard(input: {
  candidates: Candidate[];
  jobs: PublicVacancy[];
  range: ReportRange;
  now?: Date;
}): HiringDashboard {
  const now = input.now ?? new Date();
  const people = candidatesInRange(input.candidates, input.range, now);
  const jobById = new Map(input.jobs.map((j) => [j.id, j]));

  const open = input.jobs.filter((j) => j.status !== 'closed');
  const funnel = buildFunnel(people);
  const step = (key: string) => funnel.find((f) => f.key === key)?.count ?? 0;
  const closedOut = (c: Candidate) => !!c.rejected_by_candidate_at || !!c.rejected_by_school_at || c.status === 'rejected' || !!c.not_responding || !!c.joined_at || !!c.not_joined_at;

  const headline: Headline = {
    openVacancies: open.length,
    openPlaces: open.reduce((n, j) => n + openingsOf(j), 0),
    inPipeline: people.filter((c) => !closedOut(c) && !c.selected_at && c.status !== 'hired').length,
    shortlisted: step('shortlisted'),
    offers: step('offer'),
    joined: step('joined'),
    avgDaysToHire: averageDaysToHire(people),
  };

  const bySource = breakdown(
    people.map((c) => {
      const label = (c.source_label || '').trim();
      if (label) return { key: `label:${label.toLowerCase()}`, label };
      const s = c.source ?? 'other';
      return { key: s, label: SOURCE_LABEL[s] ?? 'Other' };
    }),
  );

  const bySubject = breakdown(
    people.map((c) => {
      const s = (c.applied_subject || '').trim();
      return s && !/^not stated$/i.test(s) ? { key: s.toLowerCase(), label: s } : { key: 'none', label: 'Subject not chosen' };
    }),
  );

  const byVacancy = breakdown(
    people.map((c) => {
      const j = c.job_id ? jobById.get(c.job_id) : undefined;
      return j
        ? { key: j.id, label: j.title || j.subject || 'Vacancy', href: `/admin/candidates?job=${encodeURIComponent(j.id)}` }
        : { key: 'none', label: 'Not linked to a vacancy' };
    }),
  );

  const byCampus = breakdown(
    people.map((c) => {
      const j = c.job_id ? jobById.get(c.job_id) : undefined;
      const branch = ((j?.branch as string | undefined) || '').trim();
      return branch ? { key: branch.toLowerCase(), label: branch, href: `/admin/jobs?campus=${encodeURIComponent(branch)}` } : { key: 'none', label: 'No campus set' };
    }),
  );

  return { total: people.length, headline, funnel, bySource, bySubject, byVacancy, byCampus, trend: weeklyTrend(people, input.range, now) };
}
