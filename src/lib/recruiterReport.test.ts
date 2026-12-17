import { describe, expect, it } from 'vitest';
import { activeMinutesByDay, buildRecruiterDetail, buildRecruiterRows, median, resolveWindow, rowsToCsv, type ReportInput } from './recruiterReport';

const at = (hhmm: string, day = '2026-12-10') => new Date(`${day}T${hhmm}:00+05:30`).toISOString();

describe('activeMinutesByDay', () => {
  it('joins close actions into one session and splits at long gaps', () => {
    const m = activeMinutesByDay([at('10:00'), at('10:10'), at('10:25'), at('12:00'), at('12:00')]);
    expect(m['2026-12-10']).toBe(25 + 1);
  });
  it('counts a lone action as one minute', () => {
    expect(activeMinutesByDay([at('09:00')])).toEqual({ '2026-12-10': 1 });
  });
});

describe('median and window', () => {
  it('takes the middle', () => {
    expect(median([5, 1, 9])).toBe(5);
    expect(median([2, 4])).toBe(3);
    expect(median([])).toBeNull();
  });
  it('starts today at midnight India time', () => {
    const w = resolveWindow('today', { now: new Date('2026-12-10T08:00:00Z') });
    expect(w.from).toBe('2026-12-09T18:30:00.000Z');
    expect(resolveWindow('all').from).toBeNull();
  });
});

const base = (): ReportInput => ({
  staff: [{ id: 'u1', name: 'Asha' }],
  candidates: [{ id: 'c1', name: 'Ravi', status: 'in_progress', phone: '+919876543210' }],
  ownerships: [{ candidate_id: 'c1', owner: { id: 'u1', name: 'Asha', since: at('09:00') } }],
  events: [{ id: 'e1', school_id: 's', candidate_id: 'c1', kind: 'assigned', by: { id: 'system', name: 'x', role: 'SCHOOL_ADMIN' }, to: { id: 'u1', name: 'Asha' }, created_at: at('09:00') }],
  notes: [{ id: 'n1', school_id: 's', candidate_id: 'c1', seq: 1, kind: 'call', body: 'b', author: { id: 'u1', name: 'Asha', role: 'HR' }, created_at: at('09:20'), prev_hash: '', hash: '' } as never],
  followUps: [],
  messages: [
    { id: 'm1', school_id: 's', candidate_id: 'c1', to_e164: '919876543210', direction: 'in', text: 'Hello', created_at: at('09:05') } as never,
    { id: 'm2', school_id: 's', candidate_id: 'c1', to_e164: '919876543210', text: 'Hi Ravi', sender: { id: 'u1', name: 'Asha' }, created_at: at('09:10') } as never,
  ],
  calls: [],
  audit: [{ id: 'a1', school_id: 's', actor_id: 'u1', actor_name: 'Asha', actor_role: 'HR', action: 'DECISION_SHORTLIST', resource: 'r', details: '', timestamp: at('09:30') }],
  window: { from: at('00:00'), to: at('23:00') },
  now: new Date(at('23:30')),
});

describe('buildRecruiterRows', () => {
  it('counts assignments, replies, notes, decisions, response time and active time', () => {
    const [r] = buildRecruiterRows(base());
    expect(r).toMatchObject({ assigned: 1, open: 1, replies: 1, messages: 1, notes: 1, shortlisted: 1, medianFirstResponseMin: 10 });
    expect(r.activeMinutes).toBe(30 - 10);
    expect(rowsToCsv([r]).split('\r\n')).toHaveLength(2);
  });
  it('does not count a message to someone who never wrote in as a reply', () => {
    const input = base();
    input.messages = input.messages.filter((m) => m.direction !== 'in');
    expect(buildRecruiterRows(input)[0].replies).toBe(0);
  });
  it('lists the day by day detail and the replies', () => {
    const d = buildRecruiterDetail(base(), 'u1');
    expect(d.days[0]).toMatchObject({ day: '2026-12-10', notes: 1, replies: 1, decisions: 1 });
    expect(d.replyList[0].candidateName).toBe('Ravi');
  });
});
