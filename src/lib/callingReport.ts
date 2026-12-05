/**
 * The AI calling report: what the school spent on screening calls and what it
 * got for the money (answered calls, good fits, teachers who took the test,
 * were selected and joined), as a whole, upload by upload and day by day.
 *
 * Money is what the school is charged: answered live calls only, every
 * started minute at its rate (ScreeningCall.price_inr). Calls that were not
 * answered cost nothing. Demo calls are left out.
 *
 * The people in a period are everyone with a live call placed in it; what
 * happened to them afterwards counts as of today, so a teacher called in
 * November who joined in December shows as joined in November's report.
 *
 * Pure, so it is tested without a database.
 */

import type { Candidate, LeadList, ScreeningCall } from './types';

/** '7' is not offered on the calling report, only used by the management report. */
export type CallingRange = 'month' | 'last_month' | '7' | '30' | '90' | 'all';
export const CALLING_RANGES: { key: CallingRange; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: 'all', label: 'All time' },
];

/** Calls made from a teacher's own page, not from a lead list upload. */
export const OTHER_CALLS = '_other';
export const OTHER_CALLS_LABEL = 'Calls from candidate pages';

/** An answered call shorter than this mostly bought nothing (wrong number, hung up). */
export const SHORT_CALL_SEC = 30;

const IST_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** The start (inclusive) and end (exclusive) of a range, in India time. */
export function rangeBounds(range: CallingRange, now: Date): { since: Date | null; until: Date | null } {
  const ist = new Date(now.getTime() + IST_MS);
  const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1) - IST_MS);
  if (range === 'month') return { since: monthStart(ist.getUTCFullYear(), ist.getUTCMonth()), until: null };
  if (range === 'last_month') return { since: monthStart(ist.getUTCFullYear(), ist.getUTCMonth() - 1), until: monthStart(ist.getUTCFullYear(), ist.getUTCMonth()) };
  if (range === 'all') return { since: null, until: null };
  return { since: new Date(now.getTime() - Number(range) * DAY_MS), until: null };
}

/** The India-time day of a moment, as 2026-12-05. */
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10);

export type FunnelKey = 'called' | 'answered' | 'good_fit' | 'in_candidates' | 'took_test' | 'shortlisted' | 'selected' | 'joined';
export const FUNNEL_LABEL: Record<FunnelKey, string> = {
  called: 'Called',
  answered: 'Answered',
  good_fit: 'Good fits',
  in_candidates: 'Moved to Candidates',
  took_test: 'Took the test',
  shortlisted: 'Shortlisted',
  selected: 'Selected',
  joined: 'Joined',
};
const FUNNEL_ORDER: FunnelKey[] = ['called', 'answered', 'good_fit', 'in_candidates', 'took_test', 'shortlisted', 'selected', 'joined'];

export type MoneyBucket = 'good_fit' | 'needs_look' | 'not_interested' | 'not_a_fit' | 'open';
export const MONEY_LABEL: Record<MoneyBucket, string> = {
  good_fit: 'Found good fits',
  needs_look: 'Waiting for HR to look',
  not_interested: 'Said they were not interested',
  not_a_fit: 'Did not meet what you asked for',
  open: 'Still being called',
};
const MONEY_ORDER: MoneyBucket[] = ['good_fit', 'needs_look', 'not_interested', 'not_a_fit', 'open'];

export interface SourceRow {
  /** A lead list id, or OTHER_CALLS. */
  id: string;
  name: string;
  spent_inr: number;
  calls: number;
  answered: number;
  answer_rate: number;
  good_fits: number;
  good_fit_rate: number;
  per_good_fit_inr: number | null;
  joined: number;
  per_hire_inr: number | null;
}

export interface CallingReport {
  spent_inr: number;
  /** Calls placed, answered or not. */
  calls: number;
  answered_calls: number;
  minutes: number;
  /** Spent ÷ answered calls (unanswered calls are free). */
  per_answered_call_inr: number | null;
  per_good_fit_inr: number | null;
  per_hire_inr: number | null;
  funnel: { key: FunnelKey; label: string; people: number; percent_of_called: number; per_person_inr: number | null }[];
  sources: SourceRow[];
  money: { key: MoneyBucket; label: string; people: number; spent_inr: number }[];
  short_calls: { calls: number; spent_inr: number };
  days: { day: string; spent_inr: number; answered: number; good_fits: number }[];
  /** Demo calls in the period, which are left out of everything above. */
  demo_calls: number;
  /** What each person in the period cost, for the list page. Only filled when one list is asked for. */
  per_person?: Record<string, { spent_inr: number; calls: number }>;
}

export interface CallingReportInput {
  calls: Pick<ScreeningCall, 'id' | 'candidate_id' | 'mode' | 'status' | 'started_at' | 'duration_sec' | 'price_inr' | 'recommendation' | 'interest'>[];
  people: Pick<Candidate, 'id' | 'lead' | 'shortlist_status' | 'selected_at' | 'joined_at'>[];
  lists: Pick<LeadList, 'id' | 'name'>[];
  /** Everyone who started the test or the AI interview. */
  tookTest: Set<string>;
  since: Date | null;
  until: Date | null;
  /** One lead list, or OTHER_CALLS. Absent: everything. */
  source?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const per = (spent: number, n: number) => (n > 0 ? round2(spent / n) : null);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** A call that rang (or was meant to): scheduled and skipped calls never did. */
const placed = (c: { status: ScreeningCall['status'] }) => c.status !== 'scheduled' && c.status !== 'skipped';

export function buildCallingReport(input: CallingReportInput): CallingReport {
  const people = new Map(input.people.map((p) => [p.id, p]));
  const sourceOf = (candidateId: string) => people.get(candidateId)?.lead?.list_id ?? OTHER_CALLS;
  const inPeriod = (iso: string) => {
    const t = new Date(iso).getTime();
    return (!input.since || t >= input.since.getTime()) && (!input.until || t < input.until.getTime());
  };
  const wanted = (c: { candidate_id: string }) => !input.source || sourceOf(c.candidate_id) === input.source;

  const periodCalls = input.calls.filter((c) => placed(c) && inPeriod(c.started_at) && wanted(c));
  const demoCalls = periodCalls.filter((c) => c.mode !== 'live').length;
  const calls = periodCalls.filter((c) => c.mode === 'live');
  const answered = calls.filter((c) => c.status === 'completed');
  const price = (c: { price_inr?: number }) => c.price_inr ?? 0;
  const spent = round2(calls.reduce((n, c) => n + price(c), 0));

  // Each person once, with what they cost in the period and how their calls went.
  const byPerson = new Map<string, { spent: number; calls: number; answered: boolean; proceed: boolean }>();
  for (const c of calls) {
    const p = byPerson.get(c.candidate_id) ?? { spent: 0, calls: 0, answered: false, proceed: false };
    p.spent += price(c);
    p.calls += 1;
    if (c.status === 'completed') p.answered = true;
    if (c.status === 'completed' && c.recommendation === 'proceed') p.proceed = true;
    byPerson.set(c.candidate_id, p);
  }

  // A lead is a good fit when the list says so (the AI's verdict, or HR moving them);
  // someone called from their own page is one when the AI recommended them.
  const isGoodFit = (id: string, proceed: boolean) => {
    const s = people.get(id)?.lead?.status;
    return s ? s === 'good_fit' || s === 'moved' : proceed;
  };
  const inCandidates = (id: string) => {
    const s = people.get(id)?.lead?.status;
    return s ? s === 'moved' : true;
  };

  // Each step keeps only people who passed the one before, so the funnel never widens.
  const steps = new Map<FunnelKey, string[]>();
  const called = [...byPerson.keys()];
  steps.set('called', called);
  steps.set('answered', called.filter((id) => byPerson.get(id)!.answered));
  steps.set('good_fit', steps.get('answered')!.filter((id) => isGoodFit(id, byPerson.get(id)!.proceed)));
  steps.set('in_candidates', steps.get('good_fit')!.filter(inCandidates));
  steps.set('took_test', steps.get('in_candidates')!.filter((id) => input.tookTest.has(id)));
  steps.set('shortlisted', steps.get('took_test')!.filter((id) => { const p = people.get(id); return p?.shortlist_status === 'shortlisted' || !!p?.selected_at; }));
  steps.set('selected', steps.get('shortlisted')!.filter((id) => !!people.get(id)?.selected_at));
  steps.set('joined', steps.get('selected')!.filter((id) => !!people.get(id)?.joined_at));
  const count = (k: FunnelKey) => steps.get(k)!.length;

  const funnel = FUNNEL_ORDER.map((key) => ({
    key, label: FUNNEL_LABEL[key], people: count(key), percent_of_called: pct(count(key), called.length),
    per_person_inr: per(spent, count(key)),
  }));

  // Upload by upload, best value (cheapest good fit) first; uploads with no good fit last.
  const sourceIds = new Set(called.map(sourceOf));
  const listName = new Map(input.lists.map((l) => [l.id, l.name]));
  const goodFits = new Set(steps.get('good_fit'));
  const joined = new Set(steps.get('joined'));
  const sources: SourceRow[] = [...sourceIds].map((id) => {
    const mine = calls.filter((c) => sourceOf(c.candidate_id) === id);
    const s = round2(mine.reduce((n, c) => n + price(c), 0));
    const ppl = called.filter((p) => sourceOf(p) === id);
    const ans = ppl.filter((p) => byPerson.get(p)!.answered).length;
    const gf = ppl.filter((p) => goodFits.has(p)).length;
    const j = ppl.filter((p) => joined.has(p)).length;
    return {
      id, name: id === OTHER_CALLS ? OTHER_CALLS_LABEL : listName.get(id) ?? 'A deleted upload',
      spent_inr: s, calls: mine.length, answered: ans, answer_rate: pct(ans, ppl.length),
      good_fits: gf, good_fit_rate: pct(gf, ans), per_good_fit_inr: per(s, gf), joined: j, per_hire_inr: per(s, j),
    };
  }).sort((a, b) => (a.per_good_fit_inr ?? Infinity) - (b.per_good_fit_inr ?? Infinity) || b.spent_inr - a.spent_inr);

  // Where the money went, by what became of each person.
  const bucketOf = (id: string): MoneyBucket => {
    if (goodFits.has(id)) return 'good_fit';
    const lead = people.get(id)?.lead;
    if (lead?.status === 'needs_look') return 'needs_look';
    if (lead?.status === 'waiting' || lead?.status === 'calling') return 'open';
    if (lead?.reason_key === 'not interested' || calls.some((c) => c.candidate_id === id && c.interest === 'not_interested')) return 'not_interested';
    if (!lead && !byPerson.get(id)!.answered) return 'open';
    return 'not_a_fit';
  };
  const moneyMap = new Map<MoneyBucket, { people: number; spent: number }>();
  for (const [id, p] of byPerson) {
    if (p.spent <= 0) continue;
    const b = bucketOf(id);
    const m = moneyMap.get(b) ?? { people: 0, spent: 0 };
    m.people += 1;
    m.spent += p.spent;
    moneyMap.set(b, m);
  }
  const money = MONEY_ORDER.filter((k) => moneyMap.has(k)).map((key) => ({ key, label: MONEY_LABEL[key], people: moneyMap.get(key)!.people, spent_inr: round2(moneyMap.get(key)!.spent) }));

  const short = answered.filter((c) => (c.duration_sec ?? 0) < SHORT_CALL_SEC);

  const dayMap = new Map<string, { spent: number; answered: number; good: number }>();
  for (const c of calls) {
    const d = dayOf(c.started_at);
    const v = dayMap.get(d) ?? { spent: 0, answered: 0, good: 0 };
    v.spent += price(c);
    if (c.status === 'completed') v.answered += 1;
    if (c.status === 'completed' && c.recommendation === 'proceed') v.good += 1;
    dayMap.set(d, v);
  }
  const days = [...dayMap].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, spent_inr: round2(v.spent), answered: v.answered, good_fits: v.good }));

  return {
    spent_inr: spent,
    calls: calls.length,
    answered_calls: answered.length,
    minutes: answered.reduce((n, c) => n + (Math.ceil((c.duration_sec ?? 0) / 60) || 1), 0),
    per_answered_call_inr: per(spent, answered.length),
    per_good_fit_inr: per(spent, count('good_fit')),
    per_hire_inr: per(spent, count('joined')),
    funnel,
    sources,
    money,
    short_calls: { calls: short.length, spent_inr: round2(short.reduce((n, c) => n + price(c), 0)) },
    days,
    demo_calls: demoCalls,
    ...(input.source ? { per_person: Object.fromEntries([...byPerson].map(([id, p]) => [id, { spent_inr: round2(p.spent), calls: p.calls }])) } : {}),
  };
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

/** The report in two or three plain sentences, for the top of the page and for sharing. */
export function reportSentence(r: CallingReport, periodLabel: string): string {
  if (!r.calls) return `No AI calls were made ${periodLabel.toLowerCase()}.`;
  const step = (k: FunnelKey) => r.funnel.find((f) => f.key === k)!;
  const parts = [`${periodLabel}: you spent ${inr(r.spent_inr)} on ${r.calls} ${r.calls === 1 ? 'call' : 'calls'}.`];
  parts.push(`${step('answered').people} ${step('answered').people === 1 ? 'person' : 'people'} answered and ${step('good_fit').people} ${step('good_fit').people === 1 ? 'was a good fit' : 'were good fits'}${r.per_good_fit_inr !== null ? `, ${inr(r.per_good_fit_inr)} each` : ''}.`);
  const j = step('joined').people;
  if (j) parts.push(`${j} of them joined: ${inr(r.per_hire_inr!)} per teacher hired.`);
  else if (step('selected').people) parts.push(`${step('selected').people} selected so far, nobody has joined yet.`);
  return parts.join(' ');
}

/** The report as a spreadsheet, upload by upload. */
export function callingReportCsv(r: CallingReport): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Upload', 'Spent (₹)', 'Calls', 'Answered', 'Answer rate %', 'Good fits', 'Good fit rate %', '₹ per good fit', 'Joined', '₹ per hire'];
  const row = (s: SourceRow) => [s.name, s.spent_inr, s.calls, s.answered, s.answer_rate, s.good_fits, s.good_fit_rate, s.per_good_fit_inr, s.joined, s.per_hire_inr];
  const total = ['Total', r.spent_inr, r.calls, r.funnel[1].people, r.funnel[1].percent_of_called, r.funnel[2].people, pct(r.funnel[2].people, r.funnel[1].people), r.per_good_fit_inr, r.funnel[7].people, r.per_hire_inr];
  return [head, ...r.sources.map(row), total].map((cells) => cells.map(esc).join(',')).join('\n');
}
