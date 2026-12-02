import { describe, expect, it } from 'vitest';
import { branchOpenings, monthlyRange, openingsOf, postedLabel, readVacancyPay, salaryBounds, salaryLabel, urgentOpenings } from './vacancy';
import type { Candidate, PublicVacancy } from './types';

const job = (o: Partial<PublicVacancy> = {}): PublicVacancy => ({
  id: 'j1', school_id: 's', school_name: 'S', title: 'PGT Physics', subject: 'Physics', segment: 'Grades 11-12', board: 'CBSE',
  location: '', branch: 'Main', target_branch_id: 'b1', experience_required: '', salary_range: '', posted_date: '', description: '',
  status: 'active', created_at: '2026-11-10T06:00:00.000Z', ...o,
});
const person = (o: Partial<Candidate> = {}) => ({ id: 'c', job_id: 'j1', applied_subject: 'Physics', applied_segment: 'Grades 11-12', ...o }) as Candidate;
const hired = (o: Partial<Candidate> = {}) => person({ status: 'hired', selected_at: '2026-11-20T00:00:00.000Z', ...o });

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

  it('adds up openings, filled and still open per campus, and never shows more filled than wanted', () => {
    const jobs = [
      job({ id: 'j1', openings: 3, branch: 'Main', target_branch_id: 'b1' }),
      job({ id: 'j2', openings: 1, branch: 'North', target_branch_id: 'b2', is_urgent: true }),
      job({ id: 'j3', openings: 2, branch: 'North', target_branch_id: 'b2', status: 'closed' }),
    ];
    const people = [hired({ id: 'a' }), hired({ id: 'b' }), person({ id: 'c' }), hired({ id: 'd', job_id: 'j2' }), hired({ id: 'e', job_id: 'j2' })];
    const rows = branchOpenings(jobs, people);
    const main = rows.find((r) => r.branch === 'Main')!;
    const north = rows.find((r) => r.branch === 'North')!;
    expect(main).toMatchObject({ vacancies: 1, openings: 3, filled: 2, stillOpen: 1, urgent: 0 });
    // j2 wanted one and two were selected: filled stops at one. j3 is closed: nothing left to fill.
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
    const people = [hired({ job_id: 'j5', id: 'x' }), person({ job_id: 'j2', id: 'y' })];
    const out = urgentOpenings(jobs, people);
    expect(out.map((u) => u.job.id)).toEqual(['j2', 'j1']);
    expect(out[0]).toMatchObject({ wanted: 2, filled: 0, left: 2, applicants: 1 });
  });
});
