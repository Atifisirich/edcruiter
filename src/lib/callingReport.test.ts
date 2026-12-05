import { describe, expect, it } from 'vitest';
import { buildCallingReport, callingReportCsv, OTHER_CALLS, rangeBounds, reportSentence, type CallingReportInput } from './callingReport';

const call = (id: string, candidate_id: string, over: Partial<CallingReportInput['calls'][number]> = {}): CallingReportInput['calls'][number] => ({
  id, candidate_id, mode: 'live', status: 'completed', started_at: '2026-11-10T06:00:00Z', duration_sec: 120, price_inr: 10, ...over,
});
const lead = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, lead: { list_id: 'L1', status, updated_at: '' } as never, ...extra });

const input = (over: Partial<CallingReportInput> = {}): CallingReportInput => ({
  calls: [
    call('c1', 'a', { recommendation: 'proceed' }),
    call('c2', 'b', { recommendation: 'proceed' }),
    call('c3', 'c', { status: 'no_answer', price_inr: undefined }),
    call('c4', 'd', { interest: 'not_interested', duration_sec: 20 }),
    call('c5', 'e', { mode: 'demo', price_inr: 0 }),
    call('c6', 'x', { recommendation: 'proceed', price_inr: 20 }),
    call('c7', 'a', { started_at: '2026-10-01T06:00:00Z' }),
  ],
  people: [
    lead('a', 'moved', { selected_at: 'x', shortlist_status: 'shortlisted', joined_at: 'y' }),
    lead('b', 'good_fit'),
    lead('c', 'set_aside'),
    lead('d', 'set_aside', { lead: { list_id: 'L1', status: 'set_aside', reason_key: 'not interested', updated_at: '' } }),
    { id: 'x' },
  ],
  lists: [{ id: 'L1', name: 'Naukri leads' }],
  tookTest: new Set(['a', 'x']),
  since: new Date('2026-11-01T00:00:00Z'),
  until: null,
  ...over,
});

describe('the AI calling report', () => {
  it('adds up the money and follows people from the call to joining', () => {
    const r = buildCallingReport(input());
    expect(r.spent_inr).toBe(50);
    expect(r.calls).toBe(5);
    expect(r.answered_calls).toBe(4);
    expect(r.demo_calls).toBe(1);
    expect(Object.fromEntries(r.funnel.map((f) => [f.key, f.people]))).toEqual({
      called: 5, answered: 4, good_fit: 3, in_candidates: 2, took_test: 2, shortlisted: 1, selected: 1, joined: 1,
    });
    expect(r.per_good_fit_inr).toBeCloseTo(16.67);
    expect(r.per_hire_inr).toBe(50);
    expect(r.short_calls).toEqual({ calls: 1, spent_inr: 10 });
  });

  it('compares uploads, cheapest good fit first', () => {
    const r = buildCallingReport(input());
    expect(r.sources.map((s) => [s.id, s.spent_inr, s.good_fits, s.per_good_fit_inr])).toEqual([
      ['L1', 30, 2, 15],
      [OTHER_CALLS, 20, 1, 20],
    ]);
  });

  it('says where the money went', () => {
    const r = buildCallingReport(input());
    expect(r.money.map((m) => [m.key, m.people, m.spent_inr])).toEqual([['good_fit', 3, 40], ['not_interested', 1, 10]]);
  });

  it('can show one upload, with what each person cost', () => {
    const r = buildCallingReport(input({ source: 'L1' }));
    expect(r.spent_inr).toBe(30);
    expect(r.per_person?.a).toEqual({ spent_inr: 10, calls: 1 });
  });

  it('writes the summary and the spreadsheet', () => {
    const r = buildCallingReport(input());
    expect(reportSentence(r, 'November')).toBe('November: you spent ₹50 on 5 calls. 4 people answered and 3 were good fits, ₹16.67 each. 1 of them joined: ₹50 per teacher hired.');
    expect(callingReportCsv(r).split('\n')[1]).toBe('Naukri leads,30,4,3,75,2,67,15,1,30');
    expect(reportSentence(buildCallingReport(input({ calls: [] })), 'This month')).toBe('No AI calls were made this month.');
  });
});

describe('report periods, in India time', () => {
  it('starts this month and last month at midnight in India', () => {
    const now = new Date('2026-12-05T10:00:00Z');
    expect(rangeBounds('month', now).since?.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(rangeBounds('last_month', now)).toEqual({ since: new Date('2026-10-31T18:30:00.000Z'), until: new Date('2026-11-30T18:30:00.000Z') });
    expect(rangeBounds('all', now)).toEqual({ since: null, until: null });
  });
});
