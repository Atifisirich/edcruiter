import { describe, expect, it } from 'vitest';
import { missedCallsInARow, ruleOf, suggestNotResponding, type SuggestCandidate } from './notResponding';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const rule = { enabled: true, days_without_start: 5, missed_calls: 3 };

const person = (over: Partial<SuggestCandidate> = {}): SuggestCandidate => ({
  id: 'c1',
  name: 'Asha',
  created_at: daysAgo(10),
  status: 'in_progress',
  shortlist_status: 'pending',
  current_stage_key: 'identity_verification',
  stages_completed: 0,
  ...over,
});

const call = (status: 'completed' | 'no_answer' | 'busy' | 'failed' | 'scheduled' | 'skipped', at: string, candidate_id = 'c1') => ({ candidate_id, status, started_at: at });

describe('ruleOf', () => {
  it('fills in defaults and keeps numbers sensible', () => {
    expect(ruleOf(undefined)).toEqual({ enabled: false, days_without_start: 5, missed_calls: 3 });
    expect(ruleOf({ enabled: true, days_without_start: '7', missed_calls: 2.4 })).toEqual({ enabled: true, days_without_start: 7, missed_calls: 2 });
    expect(ruleOf({ enabled: 'yes', days_without_start: -3, missed_calls: 999 })).toEqual({ enabled: false, days_without_start: 0, missed_calls: 10 });
    expect(ruleOf({ days_without_start: 'abc' }).days_without_start).toBe(5);
  });
});

describe('missedCallsInARow', () => {
  it('counts unanswered calls since the last answered one', () => {
    expect(missedCallsInARow([])).toBe(0);
    expect(missedCallsInARow([call('no_answer', daysAgo(3)), call('busy', daysAgo(2)), call('no_answer', daysAgo(1))])).toBe(3);
    expect(missedCallsInARow([call('no_answer', daysAgo(3)), call('completed', daysAgo(2)), call('no_answer', daysAgo(1))])).toBe(1);
  });
  it('ignores planned, skipped and failed calls', () => {
    expect(missedCallsInARow([
      call('no_answer', daysAgo(4)), call('failed', daysAgo(3)), call('no_answer', daysAgo(2)), call('scheduled', daysAgo(0)), call('skipped', daysAgo(1)),
    ])).toBe(2);
  });
});

describe('suggestNotResponding', () => {
  it('suggests nothing when the rule is off', () => {
    expect(suggestNotResponding([person()], [], { ...rule, enabled: false }, NOW)).toEqual([]);
    expect(suggestNotResponding([person()], [], undefined, NOW)).toEqual([]);
    expect(suggestNotResponding([person()], [], { enabled: true, days_without_start: 0, missed_calls: 0 }, NOW)).toEqual([]);
  });

  it('suggests someone invited long ago who never started, counting from the invite', () => {
    const s = suggestNotResponding([person({ whatsapp_invite_sent_at: daysAgo(6) })], [], rule, NOW);
    expect(s).toEqual([{ candidate_id: 'c1', name: 'Asha', reasons: ['Invited 6 days ago, never started'] }]);
    // A fresh invite resets the clock.
    expect(suggestNotResponding([person({ whatsapp_invite_sent_at: daysAgo(2) })], [], rule, NOW)).toEqual([]);
  });

  it('falls back to the registration date when no invite was sent', () => {
    const s = suggestNotResponding([person({ created_at: daysAgo(8) })], [], rule, NOW);
    expect(s[0].reasons).toEqual(['Registered 8 days ago, never started']);
  });

  it('leaves out people who started, or answered a call since the invite', () => {
    expect(suggestNotResponding([person({ stages_completed: 1, current_stage_key: 'written_theory' })], [], { ...rule, missed_calls: 0 }, NOW)).toEqual([]);
    expect(suggestNotResponding([person({ ai_interview_status: 'in_progress' })], [], { ...rule, missed_calls: 0 }, NOW)).toEqual([]);
    expect(suggestNotResponding([person()], [call('completed', daysAgo(1))], rule, NOW)).toEqual([]);
  });

  it('suggests someone whose last calls in a row went unanswered, with both reasons when both apply', () => {
    const calls = [call('no_answer', daysAgo(3)), call('busy', daysAgo(2)), call('no_answer', daysAgo(1))];
    const s = suggestNotResponding([person()], calls, rule, NOW);
    expect(s[0].reasons).toEqual(['Registered 10 days ago, never started', '3 calls in a row not answered']);
    // Only the missed calls when they already started.
    const started = suggestNotResponding([person({ stages_completed: 2, current_stage_key: 'micro_teaching_demo' })], calls, rule, NOW);
    expect(started[0].reasons).toEqual(['3 calls in a row not answered']);
    // Two missed calls are not enough for a rule of three.
    expect(suggestNotResponding([person({ stages_completed: 2 })], calls.slice(1), rule, NOW)).toEqual([]);
  });

  it('never suggests leads, people already set aside, selected, shortlisted, rejected, withdrawn or finished people', () => {
    const old = { created_at: daysAgo(30) };
    const skip: SuggestCandidate[] = [
      person({ ...old, id: 'lead', lead: { list_id: 'l', status: 'waiting' } as never }),
      person({ ...old, id: 'aside', not_responding: { at: daysAgo(1), by_id: 'u', by_name: 'HR' } }),
      person({ ...old, id: 'hired', status: 'hired' }),
      person({ ...old, id: 'sel', selected_at: daysAgo(2) }),
      person({ ...old, id: 'short', shortlist_status: 'shortlisted' }),
      person({ ...old, id: 'rej', status: 'rejected' }),
      person({ ...old, id: 'withdrew', rejected_by_candidate_at: daysAgo(2) }),
      person({ ...old, id: 'done', stages_completed: 5 }),
    ];
    const calls = skip.flatMap((c) => [call('no_answer', daysAgo(3), c.id), call('no_answer', daysAgo(2), c.id), call('no_answer', daysAgo(1), c.id)]);
    expect(suggestNotResponding(skip, calls, rule, NOW)).toEqual([]);
    // A lead that was moved into the main list is a normal candidate.
    expect(suggestNotResponding([person({ ...old, lead: { list_id: 'l', status: 'moved' } as never })], [], rule, NOW)).toHaveLength(1);
  });

  it('lists people with more reasons first, then by name', () => {
    const calls = [call('no_answer', daysAgo(3), 'b'), call('no_answer', daysAgo(2), 'b'), call('no_answer', daysAgo(1), 'b')];
    const s = suggestNotResponding([person({ id: 'z', name: 'Zara' }), person({ id: 'a', name: 'Anil' }), person({ id: 'b', name: 'Meena' })], calls, rule, NOW);
    expect(s.map((x) => x.name)).toEqual(['Meena', 'Anil', 'Zara']);
  });
});
