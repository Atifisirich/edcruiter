import { describe, expect, it } from 'vitest';
import { currentRound, decide, mayTake } from './hiringDecision';
import { candidateState } from './candidateProgress';
import type { Candidate } from './types';

const actor = { id: 'u1', name: 'Asha Rao' };
const NOW = '2026-11-01T10:00:00.000Z';

const base = (over: Partial<Candidate> = {}): Candidate => ({
  id: 'c1', school_id: 's1', name: 'Atif', email: 'a@b.c', phone: '9', dob: '1995-01-01', qualification: 'B.Ed',
  experience_band: 'Fresher', prior_org: '', current_salary: '', expected_salary: '', current_location: '', relocation_branches: [],
  languages: [], notice_period: '', applied_segment: 'Primary', applied_subject: 'English', target_branch_id: '', status: 'in_progress',
  current_stage_key: 'hr_policy_briefing', created_at: NOW, updated_at: NOW, ...over,
} as Candidate);

const ok = (c: Candidate, input: Parameters<typeof decide>[1]) => {
  const r = decide(c, input, actor, NOW);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('after reading the report', () => {
  it('shortlists, which moves the candidate to the Shortlisted tab', () => {
    const r = ok(base(), { action: 'shortlist' });
    expect(r.updates).toMatchObject({ shortlist_status: 'shortlisted', status: 'passed' });
    expect(candidateState({ ...base(), ...(r.updates as Partial<Candidate>) }).tab).toBe('shortlisted');
  });

  it('puts on hold without moving them out of review, with a reason and a comment', () => {
    const r = ok(base(), { action: 'hold', reasonKey: 'waiting_documents', note: 'Degree copy due Friday' });
    expect(candidateState({ ...base(), ...(r.updates as Partial<Candidate>) }).label).toBe('On hold');
    expect(r.updates).toMatchObject({ hold_reason: { key: 'waiting_documents', text: 'Waiting for documents — Degree copy due Friday', at: NOW, by: actor } });
  });

  it('refuses a hold without a reason or without a comment', () => {
    expect(decide(base(), { action: 'hold' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'hold', reasonKey: 'comparing' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'hold', reasonKey: 'comparing', note: ' ' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'hold', reasonKey: 'nonsense', note: 'abc' }, actor, NOW).ok).toBe(false);
  });

  it('needs a reason to turn someone down, records it, and says the candidate should be told', () => {
    const none = decide(base(), { action: 'reject', note: ' ' }, actor, NOW);
    expect(none.ok).toBe(false);
    expect(decide(base(), { action: 'reject', note: 'Subject depth was weak' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'reject', reasonKey: 'other', note: ' ' }, actor, NOW).ok).toBe(false);
    const r = ok(base(), { action: 'reject', reasonKey: 'weak_subject', note: 'Subject depth was weak' });
    expect(r.updates).toMatchObject({ status: 'rejected', shortlist_status: 'rejected', rejected_by_school_at: NOW, rejected_by_school_reason: 'Weak subject knowledge — Subject depth was weak', reject_reason_key: 'weak_subject' });
    expect(r.declinesCandidate).toBe(true);
    expect(candidateState({ ...base(), ...(r.updates as Partial<Candidate>) }).tab).toBe('rejected');
  });

  it('reopening clears the hold reason and the reject reason key', () => {
    const held = base({ shortlist_status: 'hold', hold_reason: { key: 'comparing', text: 'x', at: NOW, by: actor } });
    expect((ok(held, { action: 'reopen' }).updates as Record<string, unknown>).hold_reason).toBeNull();
    const rejected = base({ status: 'rejected', rejected_by_school_at: NOW, reject_reason_key: 'other' });
    expect((ok(rejected, { action: 'reopen' }).updates as Record<string, unknown>).reject_reason_key).toBeNull();
  });

  it('keeps someone for the future without rejecting them or telling them', () => {
    expect(decide(base(), { action: 'talent_pool', note: 'Good, no vacancy' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'talent_pool', availableFrom: '2026-10-01', note: 'Good' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'talent_pool', availableFrom: '2026-12-01' }, actor, NOW).ok).toBe(false);
    const r = ok(base(), { action: 'talent_pool', availableFrom: '2027-05-01', note: 'Good, no vacancy' });
    expect(r.declinesCandidate).toBe(false);
    expect(r.updates).toMatchObject({ talent_pool: { available_from: '2027-05-01', reason: 'Good, no vacancy', at: NOW, by: actor } });
    expect((r.updates as Record<string, unknown>).status).toBeUndefined();
    const pooled = { ...base(), ...(r.updates as Partial<Candidate>) };
    expect(decide(pooled, { action: 'talent_pool', availableFrom: '2027-05-01', note: 'again' }, actor, NOW).ok).toBe(false);
    expect((ok(pooled, { action: 'remove_from_pool' }).updates as Record<string, unknown>).talent_pool).toBeNull();
    expect(decide(base(), { action: 'remove_from_pool' }, actor, NOW).ok).toBe(false);
  });

  it('shortlists straight away when the test is finished', () => {
    const r = ok(base(), { action: 'shortlist', steps: { done: 5, total: 5 } });
    expect((r.updates as Record<string, unknown>).shortlisted_direct).toBeUndefined();
  });

  it('needs a reason to shortlist before the test is finished, and marks it direct', () => {
    expect(decide(base(), { action: 'shortlist', steps: { done: 2, total: 5 } }, actor, NOW).ok).toBe(false);
    const r = ok(base(), { action: 'shortlist', steps: { done: 2, total: 5 }, note: 'Met at the hiring fair' });
    expect(r.updates).toMatchObject({ shortlist_status: 'shortlisted', shortlisted_direct: { reason: 'Met at the hiring fair', at: NOW, by: actor, stages_done: 2 } });
  });

  it('reopens someone who was turned down and clears the reason', () => {
    const rejected = base({ status: 'rejected', shortlist_status: 'rejected', rejected_by_school_at: NOW, rejected_by_school_reason: 'x' });
    const r = ok(rejected, { action: 'reopen' });
    const back = { ...rejected, ...(r.updates as Partial<Candidate>) };
    expect(back.rejected_by_school_at).toBeNull();
    expect(candidateState(back).tab).not.toBe('rejected');
    expect(decide(base(), { action: 'reopen' }, actor, NOW).ok).toBe(false);
  });

  it('will not shortlist or hold someone already turned down', () => {
    const rejected = base({ status: 'rejected', rejected_by_school_at: NOW });
    expect(decide(rejected, { action: 'shortlist' }, actor, NOW).ok).toBe(false);
    expect(decide(rejected, { action: 'hold', reasonKey: 'comparing', note: 'abc' }, actor, NOW).ok).toBe(false);
  });
});

describe('the interview rounds', () => {
  const shortlisted = () => base({ status: 'passed', shortlist_status: 'shortlisted' });

  it('are only open to a shortlisted candidate', () => {
    expect(decide(base(), { action: 'round_pass', round: 'subject_lead' }, actor, NOW).ok).toBe(false);
  });

  it('go in order, and say which one is up next', () => {
    expect(currentRound(shortlisted())).toBe('subject_lead');
    const r = decide(shortlisted(), { action: 'round_pass', round: 'principal' }, actor, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/subject lead round first/i);
  });

  it('record who cleared a round, from the session, and move to the next', () => {
    const r = ok(shortlisted(), { action: 'round_pass', round: 'subject_lead', note: 'Good rapport' });
    expect(r.updates.round_results).toMatchObject({ subject_lead: { status: 'cleared', notes: 'Good rapport', reviewer_id: 'u1', reviewer_name: 'Asha Rao' } });
    expect(r.updates.interview_decisions).toEqual([expect.objectContaining({ round: 'subject_lead', decision: 'accepted', reviewer_id: 'u1', reviewer_name: 'Asha Rao' })]);
    const after = { ...shortlisted(), ...(r.updates as Partial<Candidate>) };
    expect(currentRound(after)).toBe('principal');
  });

  it('stop the process with a reason, and tell the candidate', () => {
    expect(decide(shortlisted(), { action: 'round_reject', round: 'subject_lead' }, actor, NOW).ok).toBe(false);
    const r = ok(shortlisted(), { action: 'round_reject', round: 'subject_lead', note: 'Could not explain fractions' });
    expect(r.updates).toMatchObject({ status: 'rejected', shortlist_status: 'rejected', rejected_by_school_reason: 'Could not explain fractions' });
    expect(r.declinesCandidate).toBe(true);
  });

  it('end with the management interview selecting the teacher, and the offer letter marking them hired', () => {
    let c = shortlisted();
    for (const round of ['subject_lead', 'principal', 'management'] as const) {
      const r = ok(c, { action: 'round_pass', round, note: 'Strong lesson' });
      c = { ...c, ...(r.updates as Partial<Candidate>) };
    }
    expect(c.selected_at).toBe(NOW);
    expect(c.status).toBe('passed');
    expect(candidateState(c).tab).toBe('selected');
    expect(currentRound(c)).toBeNull();

    expect(decide(base(), { action: 'offer_sent' }, actor, NOW).ok).toBe(false);
    const sent = ok(c, { action: 'offer_sent' });
    expect(sent.updates).toMatchObject({ offer_letter_sent_at: NOW, status: 'hired' });
  });

  it('record a teacher who declined, with a reason', () => {
    expect(decide(shortlisted(), { action: 'candidate_declined' }, actor, NOW).ok).toBe(false);
    const r = ok(shortlisted(), { action: 'candidate_declined', note: 'Took another offer' });
    expect(r.updates).toMatchObject({ rejected_by_candidate_at: NOW, rejected_by_candidate_reason: 'Took another offer', status: 'rejected' });
    expect(r.declinesCandidate).toBe(false);
  });
});

describe('after the offer', () => {
  const selected = () => base({ status: 'passed', shortlist_status: 'shortlisted', selected_at: NOW });
  const offered = () => {
    const c = selected();
    return { ...c, ...(ok(c, { action: 'offer_sent' }).updates as Partial<Candidate>) };
  };

  it('makes the private offer link when the offer is sent, and keeps one made before', () => {
    const c = offered();
    expect(typeof c.offer_token).toBe('string');
    expect(c.offer_token!.length).toBeGreaterThanOrEqual(24);
    const again = ok({ ...selected(), offer_token: 'kept-token-aaaaaaaaaaaaaaaaaaaa' }, { action: 'offer_sent' });
    expect(again.updates.offer_token).toBe('kept-token-aaaaaaaaaaaaaaaaaaaa');
  });

  it('records the teacher accepting, once, and only after an offer', () => {
    expect(decide(selected(), { action: 'offer_accepted' }, actor, NOW).ok).toBe(false);
    const r = ok(offered(), { action: 'offer_accepted' });
    expect(r.updates).toEqual({ offer_accepted_at: NOW, offer_accepted_via: 'staff' });
    expect(decide({ ...offered(), offer_accepted_at: NOW }, { action: 'offer_accepted' }, actor, NOW).ok).toBe(false);
  });

  it('records a decline with a reason from the list, by staff', () => {
    const r = ok(offered(), { action: 'candidate_declined', reasonKey: 'salary', note: 'Wanted 5k more' });
    expect(r.updates).toMatchObject({ rejected_by_candidate_reason_key: 'salary', rejected_by_candidate_reason: 'Wanted 5k more', rejected_by_candidate_via: 'staff', status: 'rejected' });
    const after = { ...offered(), ...(r.updates as Partial<Candidate>) };
    expect(candidateState(after)).toMatchObject({ tab: 'declined', label: 'Declined offer', stepLabel: 'Offer sent' });
    expect(decide(after, { action: 'candidate_declined', reasonKey: 'salary' }, actor, NOW).ok).toBe(false);
    expect(decide(offered(), { action: 'candidate_declined', reasonKey: 'other' }, actor, NOW).ok).toBe(false);
  });

  it('marks joined on a chosen day (today by default), with who marked it', () => {
    expect(decide(base(), { action: 'joined' }, actor, NOW).ok).toBe(false);
    const today = ok(offered(), { action: 'joined' });
    expect(today.updates).toMatchObject({ joined_at: '2026-11-01', joined_marked_by: { id: 'u1', name: 'Asha Rao' } });
    const r = ok(offered(), { action: 'joined', date: '2026-12-15' });
    const after = { ...offered(), ...(r.updates as Partial<Candidate>) };
    expect(after.joined_at).toBe('2026-12-15');
    expect(candidateState(after)).toMatchObject({ tab: 'selected', label: 'Joined' });
    expect(decide(after, { action: 'joined' }, actor, NOW).ok).toBe(false);
    expect(decide(offered(), { action: 'joined', date: 'soon' }, actor, NOW).ok).toBe(false);
  });

  it('marks did not join with a reason, and an admin can undo either', () => {
    expect(decide(offered(), { action: 'not_joined' }, actor, NOW).ok).toBe(false);
    const r = ok(offered(), { action: 'not_joined', note: 'Did not turn up on the day' });
    expect(r.updates).toMatchObject({ not_joined_at: NOW, not_joined_reason: 'Did not turn up on the day' });
    const after = { ...offered(), ...(r.updates as Partial<Candidate>) };
    expect(candidateState(after).label).toBe('Did not join');
    const undone = ok(after, { action: 'undo_joined' });
    expect(undone.updates).toMatchObject({ joined_at: null, not_joined_at: null, not_joined_reason: null });
    expect(decide(offered(), { action: 'undo_joined' }, actor, NOW).ok).toBe(false);
    expect(mayTake('undo_joined', { role: 'HR' })).toBe(false);
    expect(mayTake('undo_joined', { role: 'SCHOOL_ADMIN' })).toBe(true);
    expect(mayTake('joined', { role: 'HR' })).toBe(true);
  });

  it('calls someone who withdrew before any offer "Withdrew"', () => {
    const r = ok(base({ status: 'passed', shortlist_status: 'shortlisted' }), { action: 'candidate_declined', reasonKey: 'personal' });
    expect(candidateState({ ...base(), ...(r.updates as Partial<Candidate>) }).label).toBe('Withdrew');
  });
});

describe('offers sent before links existed', () => {
  it('can be given a link once', () => {
    const old = base({ status: 'hired', selected_at: NOW, offer_letter_sent_at: NOW });
    const r = ok(old, { action: 'offer_link' });
    expect(typeof r.updates.offer_token).toBe('string');
    expect(decide({ ...old, offer_token: 'x'.repeat(30) }, { action: 'offer_link' }, actor, NOW).ok).toBe(false);
    expect(decide(base(), { action: 'offer_link' }, actor, NOW).ok).toBe(false);
  });
});
