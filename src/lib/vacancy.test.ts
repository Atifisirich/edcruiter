import { describe, expect, it } from 'vitest';
import { branchOpenings, campusFunnel, declineSummary, funnelTotal, monthlyRange, vacancyFunnel, openingsOf, postedLabel, readVacancyPay, salaryBounds, salaryLabel, urgentOpenings } from './vacancy';
import type { Candidate, PublicVacancy } from './types';

const job = (o: Partial<PublicVacancy> = {}): PublicVacancy => ({
  id: 'j1', school_id: 's', school_name: 'S', title: 'PGT Physics', subject: 'Physics', segment: 'Grades 11-12', board: 'CBSE',
  location: '', branch: 'Main', target_branch_id: 'b1', experience_required: '', salary_range: '', posted_date: '', description: '',
  status: 'active', created_at: '2026-11-10T06:00:00.000Z', ...o,
});
const person = (o: Partial<Candidate> = {}) => ({ id: 'c', job_id: 'j1', applied_subject: 'Physics', applied_segment: 'Grades 11-12', ...o }) as Candidate;
const hired = (o: Partial<Candidate> = {}) => person({ status: 'hired', selected_at: '2026-11-20T00:00:00.000Z', ...o });
const joined = (o: Partial<Candidate> = {}) => hired({ offer_letter_sent_at: '2026-11-21', offer_accepted_at: '2026-11-22', joined_at: '2026-12-01', ...o });

describe('posted date', () => {
  it('shows the real date, not "Just now"', () => {
    const label = postedLabel(job({ posted_date: 'Just now' }), new Date('2026-11-13T06:00:00.000Z').getTime());
    expect(label).toBe('Posted 10 Nov 2026 · 3 days ago');
  });
  it('says today and yesterday, and drops "ago" for old ones', () => {
    const at = (d: string) => new Date(d).getTime();
    expect(postedLabel(job(), at('2026-11-10T09:00:00.000Z'))).toContain('today');
    expect(postedLabel(job(), at('2026-11-11T09:00:00.000Z'))).toContain('yesterday');
    expect(postedLabel(job(), at('2027-03-01T09:00:00.000Z'))).toBe('Posted 10 Nov 2026');
  });
  it('is blank when nothing parses', () => expect(postedLabel(job({ created_at: '', posted_date: 'Just now' }))).toBe(''));
});

describe('salary is always a month', () => {
  it('prints the saved monthly figures', () => {
    expect(salaryLabel(job({ salary_min_monthly: 40000, salary_max_monthly: 55000 }))).toBe('₹40,000 – ₹55,000 / month');
    expect(monthlyRange(45000, 45000)).toBe('₹45,000 / month');
  });
  it('turns an older LPA range into a month', () => {
    expect(salaryLabel(job({ salary_range: '₹7.8 LPA – ₹9.5 LPA' }))).toBe('₹65,000 – ₹79,167 / month');
    expect(salaryLabel(job({ salary_range: '6 to 8 LPA' }))).toBe('₹50,000 – ₹66,667 / month');
    expect(salaryBounds(job({ salary_range: '₹7.8 LPA – ₹9.5 LPA' })).fromText).toBe(true);
  });
  it('keeps text it cannot read, and says when there is none', () => {
    expect(salaryLabel(job({ salary_range: 'As per norms' }))).toBe('As per norms');
    expect(salaryLabel(job({ salary_range: '' }))).toBe('Not stated');
  });
});

describe('readVacancyPay', () => {
  it('stores monthly figures and the text from them', () => {
    const r = readVacancyPay({ salary_min_monthly: '40,000', salary_max_monthly: 55000, openings: 3, is_urgent: true });
    expect(r).toEqual({ ok: true, patch: { salary_min_monthly: 40000, salary_max_monthly: 55000, salary_range: '₹40,000 – ₹55,000 / month', openings: 3, is_urgent: true } });
  });
  it('refuses a yearly figure, a reversed range and bad openings', () => {
    expect(readVacancyPay({ salary_min_monthly: '7.8 LPA' }).ok).toBe(false);
    expect(readVacancyPay({ salary_min_monthly: 500 }).ok).toBe(false);
    expect(readVacancyPay({ salary_min_monthly: 60000, salary_max_monthly: 40000 }).ok).toBe(false);
    expect(readVacancyPay({ openings: 0 }).ok).toBe(false);
    expect(readVacancyPay({ openings: 1.5 }).ok).toBe(false);
  });
  it('leaves everything alone when nothing is sent', () => expect(readVacancyPay({})).toEqual({ ok: true, patch: {} }));
});

describe('openings by campus', () => {
  it('counts a missing openings number as one', () => expect(openingsOf(job())).toBe(1));

  it('adds up openings, filled (joined) and still open per campus, and never shows more filled than wanted', () => {
    const jobs = [
      job({ id: 'j1', openings: 3, branch: 'Main', target_branch_id: 'b1' }),
      job({ id: 'j2', openings: 1, branch: 'North', target_branch_id: 'b2', is_urgent: true }),
      job({ id: 'j3', openings: 2, branch: 'North', target_branch_id: 'b2', status: 'closed' }),
    ];
    const people = [joined({ id: 'a' }), joined({ id: 'b' }), hired({ id: 'f' }), person({ id: 'c' }), joined({ id: 'd', job_id: 'j2' }), joined({ id: 'e', job_id: 'j2' })];
    const rows = branchOpenings(jobs, people);
    const main = rows.find((r) => r.branch === 'Main')!;
    const north = rows.find((r) => r.branch === 'North')!;
    expect(main).toMatchObject({ vacancies: 1, openings: 3, filled: 2, stillOpen: 1, urgent: 0 });
    // j2 wanted one and two joined: filled stops at one. j3 is closed: nothing left to fill.
    expect(north).toMatchObject({ vacancies: 2, openings: 3, filled: 1, stillOpen: 0, urgent: 0 });
  });
});

describe('urgent openings', () => {
  it('lists open urgent vacancies with places left, oldest first', () => {
    const jobs = [
      job({ id: 'j1', is_urgent: true, created_at: '2026-11-12T00:00:00.000Z' }),
      job({ id: 'j2', is_urgent: true, created_at: '2026-11-01T00:00:00.000Z', openings: 2 }),
      job({ id: 'j3', is_urgent: true, status: 'closed' }),
      job({ id: 'j4', is_urgent: false }),
      job({ id: 'j5', is_urgent: true, openings: 1 }),
    ];
    // j1 has someone selected who has not joined yet: still urgent, because selected is not filled.
    const people = [joined({ job_id: 'j5', id: 'x' }), person({ job_id: 'j2', id: 'y' }), hired({ job_id: 'j1', id: 'z' })];
    const out = urgentOpenings(jobs, people);
    expect(out.map((u) => u.job.id)).toEqual(['j2', 'j1']);
    expect(out[0]).toMatchObject({ wanted: 2, filled: 0, left: 2, applicants: 1 });
  });
});

describe('vacancy funnel', () => {
  const at = '2026-11-25T00:00:00.000Z';
  const people = [
    person({ id: 'invited', status: 'in_progress', stages_completed: 0 } as Partial<Candidate>),
    person({ id: 'midway', status: 'in_progress', stages_completed: 2 } as Partial<Candidate>),
    person({ id: 'done', status: 'in_progress', stages_completed: 5 } as Partial<Candidate>),
    person({ id: 'short', status: 'in_progress', stages_completed: 5, shortlist_status: 'shortlisted' } as Partial<Candidate>),
    hired({ id: 'sel' }),
    hired({ id: 'offered', offer_letter_sent_at: at }),
    hired({ id: 'accepted', offer_letter_sent_at: at, offer_accepted_at: at }),
    joined({ id: 'in' }),
    hired({ id: 'noshow', offer_letter_sent_at: at, offer_accepted_at: at, not_joined_at: at }),
    hired({ id: 'salary', offer_letter_sent_at: at, rejected_by_candidate_at: at, rejected_by_candidate_reason_key: 'salary' }),
    person({ id: 'salary2', shortlist_status: 'shortlisted', rejected_by_candidate_at: at, rejected_by_candidate_reason_key: 'salary' }),
    person({ id: 'far', rejected_by_candidate_at: at, rejected_by_candidate_reason_key: 'location' }),
    person({ id: 'quiet', rejected_by_candidate_at: at }),
    person({ id: 'no', status: 'rejected', shortlist_status: 'shortlisted', rejected_by_school_at: at }),
    person({ id: 'no2', status: 'rejected' }),
    person({ id: 'ghost', status: 'in_progress', not_responding: { at } } as unknown as Partial<Candidate>),
    person({ id: 'lead', lead: { status: 'screening' } } as unknown as Partial<Candidate>),
    person({ id: 'moved', status: 'in_progress', lead: { status: 'moved' } } as unknown as Partial<Candidate>),
    person({ id: 'other', job_id: 'j9' }),
  ];

  it('counts each column by its rule, once per person', () => {
    const f = vacancyFunnel(job({ openings: 2 }), people);
    expect(f).toMatchObject({
      openings: 2,
      applied: 17, // everyone linked, minus the lead still on its list and the other vacancy's applicant
      inTest: 3, // invited, midway, and the lead that was moved
      shortlisted: 1, // only "short": the declined and rejected shortlisted ones are closed
      selected: 5, // sel, offered, accepted, in, noshow (the salary decline is not selected)
      offerSent: 5,
      offerAccepted: 3,
      declined: 4,
      rejected: 2,
      notResponding: 1,
      joined: 1,
      notJoined: 1,
      filled: 1,
      stillOpen: 1,
      waitingToJoin: 3, // sel, offered, accepted
    });
    expect(f.declineReasons).toEqual({ salary: 2, location: 1, none: 1 });
    expect(declineSummary(f.declineReasons)).toBe('Salary 2, Location 1, No reason given 1');
  });

  it('a rejection by the school is not also a decline, and a decline wins over a school rejection', () => {
    const f = vacancyFunnel(job(), [person({ id: 'x', status: 'rejected', rejected_by_candidate_at: at })]);
    expect(f).toMatchObject({ declined: 1, rejected: 0 });
  });

  it('caps filled at the openings and leaves nothing open', () => {
    const f = vacancyFunnel(job({ openings: 1 }), [joined({ id: 'a' }), joined({ id: 'b' })]);
    expect(f).toMatchObject({ joined: 2, filled: 1, stillOpen: 0 });
  });

  it('a closed vacancy has nothing still open', () => {
    expect(vacancyFunnel(job({ openings: 3, status: 'closed' }), [joined()])).toMatchObject({ filled: 1, stillOpen: 0, closed: true });
  });

  it('selected is not filled: still open until they join', () => {
    expect(vacancyFunnel(job({ openings: 2 }), [hired({ id: 'a' }), hired({ id: 'b' })])).toMatchObject({ selected: 2, filled: 0, stillOpen: 2, waitingToJoin: 2 });
  });

  it('adds up by campus, with totals and reasons merged', () => {
    const jobs = [
      job({ id: 'j1', openings: 2, branch: 'Main', target_branch_id: 'b1' }),
      job({ id: 'j2', openings: 1, branch: 'Main', target_branch_id: 'b1', is_urgent: true }),
      job({ id: 'j3', openings: 4, branch: 'North', target_branch_id: 'b2', status: 'closed' }),
    ];
    const ppl = [
      joined({ id: 'a' }),
      person({ id: 'b', job_id: 'j2', rejected_by_candidate_at: at, rejected_by_candidate_reason_key: 'timing' }),
      person({ id: 'c', job_id: 'j1', rejected_by_candidate_at: at, rejected_by_candidate_reason_key: 'timing' }),
      joined({ id: 'd', job_id: 'j3' }),
    ];
    const rows = campusFunnel(jobs, ppl);
    expect(rows.map((r) => r.branch)).toEqual(['Main', 'North']);
    expect(rows[0]).toMatchObject({ vacancies: 2, openings: 3, applied: 3, joined: 1, filled: 1, stillOpen: 2, urgent: 1, declineReasons: { timing: 2 } });
    expect(rows[1]).toMatchObject({ vacancies: 1, openings: 4, filled: 1, stillOpen: 0, urgent: 0 });
    expect(funnelTotal(rows)).toMatchObject({ openings: 7, applied: 4, joined: 2, filled: 2, stillOpen: 2, declined: 2, declineReasons: { timing: 2 } });
  });
});
