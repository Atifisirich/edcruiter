import { describe, expect, it } from 'vitest';
import { dueForReminder, inReminderWindow, peopleToRemind, upcomingFor } from './interviewReminder';
import type { ScheduledInterview } from './types';

const now = new Date('2026-01-10T10:00:00Z');
const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();
const make = (o: Partial<ScheduledInterview>): ScheduledInterview => ({
  id: 'i1', school_id: 's', candidate_id: 'c', round: 'round1' as never, assigned_user_id: 'rev', assigned_user_name: 'R',
  scheduled_at: at(4), duration_minutes: 30, meeting_link: 'https://meet', status: 'scheduled', scheduled_by_id: 'hr', scheduled_by_name: 'H',
  created_at: '', updated_at: '', ...o,
});

describe('interview reminder', () => {
  it('reminds the interviewer and the HR who booked it, once each', () => {
    expect(peopleToRemind(make({}))).toEqual(['rev', 'hr']);
    expect(peopleToRemind(make({ scheduled_by_id: 'rev' }))).toEqual(['rev']);
  });
  it('window is the last 5 minutes before the start', () => {
    expect(inReminderWindow(at(5), now)).toBe(true);
    expect(inReminderWindow(at(6), now)).toBe(false);
    expect(inReminderWindow(at(0), now)).toBe(false);
    expect(inReminderWindow(at(-1), now)).toBe(false);
  });
  it('is due only when booked, inside the window and not reminded', () => {
    expect(dueForReminder([make({})], now)).toHaveLength(1);
    expect(dueForReminder([make({ reminded_at: at(-1) })], now)).toHaveLength(0);
    expect(dueForReminder([make({ status: 'cancelled' })], now)).toHaveLength(0);
    expect(dueForReminder([make({ scheduled_at: at(30) })], now)).toHaveLength(0);
  });
  it('lists only my upcoming interviews, soonest first', () => {
    const list = [make({ id: 'a', scheduled_at: at(8) }), make({ id: 'b', scheduled_at: at(2) }), make({ id: 'c', assigned_user_id: 'x', scheduled_by_id: 'y' }), make({ id: 'd', scheduled_at: at(40) })];
    expect(upcomingFor(list, 'rev', now, 10).map((i) => i.id)).toEqual(['b', 'a']);
  });
});
