/**
 * The reviewer's desk ("My reviews"): which teachers need them most, how long
 * each has waited, which interviews come next, and what happened to the
 * teachers they already reviewed. Pure, so it is tested without a page.
 */

import type { Candidate, ScheduledInterview } from './types';
import { candidateState } from './candidateProgress';

const DAY_MS = 86_400_000;

/**
 * Most urgent first:
 * - review_due: the interview has happened and no review was given, so hiring waits on them
 * - booked: an interview is coming up; the review follows it
 * - not_booked: no interview yet; they can read the report now
 */
export type WaitingBucket = 'review_due' | 'booked' | 'not_booked';

export const BUCKET_ORDER: WaitingBucket[] = ['review_due', 'booked', 'not_booked'];

export const BUCKET_LABEL: Record<WaitingBucket, string> = {
  review_due: 'Interview done, review due',
  booked: 'Interview booked',
  not_booked: 'Not interviewed yet',
};

/** After this many days of waiting a teacher is shown in amber. */
export const WAITING_LONG_DAYS = 2;

export interface WaitingItem<C extends Pick<Candidate, 'id'>> {
  c: C;
  roundId: string;
  bucket: WaitingBucket;
  /** Whole days since HR gave them the teacher. Null when the date is not known. */
  waitingDays: number | null;
  /** The upcoming interview, for "Interview booked". */
  nextInterview?: ScheduledInterview;
}

const endOf = (i: ScheduledInterview) => new Date(i.scheduled_at).getTime() + (i.duration_minutes || 0) * 60_000;

/** Sorts teachers into the three groups, most urgent group first and the longest waiting first inside each. */
export function groupWaiting<C extends Pick<Candidate, 'id' | 'round_assignments'>>(
  items: { c: C; roundId: string }[],
  interviews: ScheduledInterview[],
  now: Date = new Date(),
): WaitingItem<C>[] {
  const t = now.getTime();
  const out = items.map(({ c, roundId }) => {
    const theirs = interviews.filter((i) => i.candidate_id === c.id && i.status !== 'cancelled');
    // Prefer interviews for this round; older interviews may carry another round's name.
    const forRound = theirs.filter((i) => i.round === roundId);
    const pool = forRound.length ? forRound : theirs;
    const done = pool.some((i) => i.status === 'completed' || endOf(i) <= t);
    const upcoming = pool.filter((i) => i.status === 'scheduled' && endOf(i) > t).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
    const bucket: WaitingBucket = done ? 'review_due' : upcoming.length ? 'booked' : 'not_booked';
    const assignedAt = c.round_assignments?.[roundId]?.assigned_at;
    const since = assignedAt ? new Date(assignedAt).getTime() : NaN;
    const waitingDays = Number.isNaN(since) ? null : Math.max(0, Math.floor((t - since) / DAY_MS));
    return { c, roundId, bucket, waitingDays, ...(upcoming[0] ? { nextInterview: upcoming[0] } : {}) };
  });
  return out.sort((a, b) =>
    BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket)
    || (b.waitingDays ?? -1) - (a.waitingDays ?? -1));
}

export type ScheduleGroup = 'today' | 'week' | 'later';

export const SCHEDULE_LABEL: Record<ScheduleGroup, string> = { today: 'Today', week: 'This week', later: 'Later' };

/**
 * Interviews still to come (or under way, up to an hour past the start), the
 * next one on its own, and the rest grouped as today, the next seven days and later.
 */
export function scheduleOf(interviews: ScheduledInterview[], now: Date = new Date()): {
  next: ScheduledInterview | null;
  groups: { key: ScheduleGroup; items: ScheduledInterview[] }[];
  total: number;
} {
  const t = now.getTime();
  const live = interviews
    .filter((i) => i.status === 'scheduled' && Math.max(endOf(i), new Date(i.scheduled_at).getTime() + 60 * 60_000) > t)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const [next = null, ...rest] = live;
  const endOfToday = new Date(now); endOfToday.setHours(23, 59, 59, 999);
  const weekEnd = endOfToday.getTime() + 6 * DAY_MS;
  const groups: Record<ScheduleGroup, ScheduledInterview[]> = { today: [], week: [], later: [] };
  for (const i of rest) {
    const s = new Date(i.scheduled_at).getTime();
    groups[s <= endOfToday.getTime() ? 'today' : s <= weekEnd ? 'week' : 'later'].push(i);
  }
  return {
    next,
    groups: (['today', 'week', 'later'] as const).map((key) => ({ key, items: groups[key] })),
    total: live.length,
  };
}

/** Interviews that start today, counting the next one. */
export function interviewsToday(interviews: ScheduledInterview[], now: Date = new Date()): number {
  const s = scheduleOf(interviews, now);
  const today = new Date(now).toDateString();
  return (s.next && new Date(s.next.scheduled_at).toDateString() === today ? 1 : 0) + s.groups[0].items.length;
}

export type Outcome = { label: string; tone: 'emerald' | 'rose' | 'slate' | 'indigo' };

/** What happened to a teacher after the review, in the reviewer's words. */
export function outcomeOf(c: Parameters<typeof candidateState>[0]): Outcome {
  const s = candidateState(c);
  if (s.tab === 'selected') {
    if (c.joined_at) return { label: 'Joined', tone: 'emerald' };
    if (c.not_joined_at) return { label: 'Did not join', tone: 'rose' };
    return { label: c.offer_letter_sent_at ? 'Selected, offer sent' : 'Selected', tone: 'emerald' };
  }
  if (s.tab === 'declined') return { label: 'Teacher declined', tone: 'rose' };
  if (s.tab === 'rejected') return { label: 'Not selected', tone: 'rose' };
  return { label: 'Still in process', tone: 'slate' };
}
