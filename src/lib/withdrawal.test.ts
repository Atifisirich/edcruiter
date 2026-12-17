import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { withdrawalNote } from './withdrawalReasons';
import { decide } from './hiringDecision';
import type { Candidate, ScheduledInterview, School } from './types';

describe('why a teacher withdrew', () => {
  it('needs a reason from the list, and words for Other', () => {
    expect(withdrawalNote('', '').ok).toBe(false);
    expect(withdrawalNote('Made up reason', 'x').ok).toBe(false);
    expect(withdrawalNote('Other', 'no').ok).toBe(false);
    expect(withdrawalNote('Other', 'family event')).toEqual({ ok: true, note: 'Other: family event' });
    expect(withdrawalNote('Accepted another job', '')).toEqual({ ok: true, note: 'Accepted another job' });
    expect(withdrawalNote('Salary is too low', ' wanted 40k ')).toEqual({ ok: true, note: 'Salary is too low: wanted 40k' });
  });

  it('closes a shortlisted teacher as withdrawn, with the reason', () => {
    const c = { id: 'c1', status: 'passed', shortlist_status: 'shortlisted' } as Candidate;
    const out = decide(c, { action: 'candidate_declined', note: 'Accepted another job' }, { id: 'u', name: 'HR' }, undefined, undefined as never);
    if (!out.ok) throw new Error(out.error);
    expect(out.updates).toMatchObject({ status: 'rejected', rejected_by_candidate_reason: 'Accepted another job' });
    expect(out.declinesCandidate).toBe(false);
  });
});

describe('booked interviews when a teacher withdraws', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let svc: typeof import('./withdrawal');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'withdraw-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    svc = await import('./withdrawal');
    db.createSchool({ id: 's_w', name: 'W School', code: 'WSC', primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
    db.createCandidate({ id: 'c_w', school_id: 's_w', name: 'Asha', applied_subject: 'English', applied_segment: 'Primary' } as Candidate);
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('cancels each open interview and tells the reviewer, leaving finished ones alone', () => {
    const base = { school_id: 's_w', candidate_id: 'c_w', round: 'rm', assigned_user_id: 'u_rev', assigned_user_name: 'Rev', scheduled_at: '2026-12-05T10:00:00Z', duration_minutes: 30, meeting_link: '', scheduled_by_id: 'u', scheduled_by_name: 'HR', created_at: 'x', updated_at: 'x' };
    db.createScheduledInterview({ ...base, id: 'iv1', status: 'scheduled' } as ScheduledInterview);
    db.createScheduledInterview({ ...base, id: 'iv2', status: 'completed' } as ScheduledInterview);
    expect(svc.cancelOpenInterviews('s_w', 'c_w', 'HR', 'the teacher withdrew')).toBe(1);
    const all = db.getScheduledInterviewsByCandidate('s_w', 'c_w');
    expect(all.find((i) => i.id === 'iv1')?.status).toBe('cancelled');
    expect(all.find((i) => i.id === 'iv2')?.status).toBe('completed');
    expect(svc.cancelOpenInterviews('s_w', 'c_w', 'HR', 'again')).toBe(0);
  });
});
