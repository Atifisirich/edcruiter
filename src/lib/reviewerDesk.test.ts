import { describe, expect, it } from 'vitest';
import type { ScheduledInterview } from './types';
import { groupWaiting, interviewsToday, outcomeOf, scheduleOf } from './reviewerDesk';

const NOW = new Date('2026-12-03T10:00:00+05:30');
const iv = (over: Partial<ScheduledInterview>): ScheduledInterview => ({
  id: Math.random().toString(36).slice(2), school_id: 's', candidate_id: 'a', round: 'r1',
  assigned_user_id: 'u', assigned_user_name: 'U', scheduled_at: '2026-12-03T15:00:00+05:30', duration_minutes: 30,
  meeting_link: 'https://meet', status: 'scheduled', scheduled_by_id: 'h', scheduled_by_name: 'H', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  ...over,
});
const person = (id: string, assignedDaysAgo?: number) => ({
  id,
  round_assignments: assignedDaysAgo === undefined ? undefined : {
    r1: { user_id: 'u', user_name: 'U', assigned_by_name: 'H', assigned_at: new Date(NOW.getTime() - assignedDaysAgo * 86_400_000).toISOString() },
  },
});

describe('groupWaiting', () => {
  it('puts a finished interview without a review first, then booked, then not interviewed, longest waiting first', () => {
    const items = [
      { c: person('none-new', 0), roundId: 'r1' },
      { c: person('none-old', 5), roundId: 'r1' },
      { c: person('booked', 1), roundId: 'r1' },
      { c: person('done', 3), roundId: 'r1' },
    ];
    const interviews = [
      iv({ candidate_id: 'booked' }),
      iv({ candidate_id: 'done', scheduled_at: '2026-12-02T11:00:00+05:30' }),
    ];
    const out = groupWaiting(items, interviews, NOW);
    expect(out.map((x) => [x.c.id, x.bucket, x.waitingDays])).toEqual([
      ['done', 'review_due', 3],
      ['booked', 'booked', 1],
      ['none-old', 'not_booked', 5],
      ['none-new', 'not_booked', 0],
    ]);
    expect(out[1].nextInterview?.candidate_id).toBe('booked');
  });

  it('ignores cancelled interviews and leaves the waiting time unknown without an assignment date', () => {
    const out = groupWaiting([{ c: person('x'), roundId: 'r1' }], [iv({ candidate_id: 'x', status: 'cancelled', scheduled_at: '2026-12-01T10:00:00Z' })], NOW);
    expect(out[0]).toMatchObject({ bucket: 'not_booked', waitingDays: null });
  });

  it('counts an interview marked completed as done even before its end time', () => {
    const out = groupWaiting([{ c: person('x', 1), roundId: 'r1' }], [iv({ candidate_id: 'x', status: 'completed' })], NOW);
    expect(out[0].bucket).toBe('review_due');
  });
});

describe('scheduleOf', () => {
  it('shows the next interview on its own and groups the rest as today, this week and later', () => {
    const list = [
      iv({ id: 'later', scheduled_at: '2026-12-20T10:00:00+05:30' }),
      iv({ id: 'today2', scheduled_at: '2026-12-03T17:00:00+05:30' }),
      iv({ id: 'next', scheduled_at: '2026-12-03T12:00:00+05:30' }),
      iv({ id: 'week', scheduled_at: '2026-12-06T10:00:00+05:30' }),
      iv({ id: 'gone', scheduled_at: '2026-12-02T10:00:00+05:30' }),
      iv({ id: 'cancelled', status: 'cancelled', scheduled_at: '2026-12-03T13:00:00+05:30' }),
    ];
    const s = scheduleOf(list, NOW);
    expect(s.next?.id).toBe('next');
    expect(s.groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([['today', ['today2']], ['week', ['week']], ['later', ['later']]]);
    expect(s.total).toBe(4);
    expect(interviewsToday(list, NOW)).toBe(2);
  });

  it('keeps an interview that is under way', () => {
    const s = scheduleOf([iv({ scheduled_at: '2026-12-03T09:40:00+05:30' })], NOW);
    expect(s.next).not.toBeNull();
  });
});

describe('outcomeOf', () => {
  const base = { status: 'passed', shortlist_status: 'shortlisted', current_stage_key: 'hr_policy_briefing', selected_at: null, rejected_by_school_at: null, rejected_by_candidate_at: null } as never;
  it('says what happened after the review', () => {
    expect(outcomeOf(base).label).toBe('Still in process');
    expect(outcomeOf({ ...(base as object), selected_at: 'x', joined_at: 'y' } as never).label).toBe('Joined');
    expect(outcomeOf({ ...(base as object), selected_at: 'x', offer_letter_sent_at: 'y' } as never).label).toBe('Selected, offer sent');
    expect(outcomeOf({ ...(base as object), rejected_by_candidate_at: 'x' } as never).label).toBe('Teacher declined');
    expect(outcomeOf({ ...(base as object), status: 'rejected', rejected_by_school_at: 'x' } as never).label).toBe('Not selected');
  });
});
