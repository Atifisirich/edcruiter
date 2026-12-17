import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AssessmentPack, Candidate, School, StageResult, User } from './types';

describe('a teacher is only given a test that exists', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let gate: typeof import('./testGate');
  let assign: typeof import('./subjectAssign');

  const pack = (subject: string, segment: string, status: AssessmentPack['status'] = 'active') => ({
    id: `p_${subject}_${segment}`.replace(/\W/g, '_'), school_id: 's_g', title: subject, subject, segment, board: 'CBSE', status, mcqs: [], created_at: 'x',
  }) as unknown as AssessmentPack;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    gate = await import('./testGate');
    assign = await import('./subjectAssign');
    db.createSchool({ id: 's_g', name: 'Gate School', code: 'GAT', subjects: ['All subjects', 'Sanskrit'], primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
    db.createAssessmentPack(pack('Biology', 'Middle school (Grades 6–8)'));
    db.createAssessmentPack(pack('Physics', 'Secondary (Grades 9-10)', 'draft'));
    db.createAssessmentPack(pack('General', 'Secondary (Grades 9-10)'));
    db.createUser({ id: 'u_hr', school_id: 's_g', name: 'HR', email: 'hr@x.in', role: 'HR' } as User);
    db.createCandidate({ id: 'c_g', school_id: 's_g', name: 'Meera', applied_subject: 'General', applied_segment: 'Middle school (Grades 6–8)' } as Candidate);
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('says what is missing: no subject, no test, or ready', () => {
    expect(gate.testStatus('s_g', 'General', 'Middle school (Grades 6–8)')).toEqual({ state: 'needs_subject' });
    expect(gate.testStatus('s_g', 'Biology', 'Middle school (Grades 6–8)')).toEqual({ state: 'ready' });
    expect(gate.testStatus('s_g', 'Physics', 'Secondary (Grades 9-10)')).toMatchObject({ state: 'missing' }); // only a draft
    expect(gate.testStatus('s_g', 'Biology', 'Senior secondary (Grades 11–12)')).toMatchObject({ state: 'missing' });
  });

  it('refuses a link for a subject with no test, and allows one while the teacher is to choose', () => {
    expect(gate.linkBlockReason({ school_id: 's_g', applied_subject: 'Physics', applied_segment: 'Secondary (Grades 9-10)' })).toMatch(/no active test for Physics/);
    expect(gate.linkBlockReason({ school_id: 's_g', applied_subject: 'Biology', applied_segment: 'Middle school (Grades 6–8)' })).toBeNull();
    expect(gate.linkBlockReason({ school_id: 's_g', applied_subject: 'General', applied_segment: 'x' })).toBeNull();
  });

  it('offers only subjects with an active test, never the General one', () => {
    expect(gate.subjectChoices('s_g')).toEqual([{ subject: 'Biology', segments: ['Middle school (Grades 6–8)'] }]);
  });

  it('tells the hiring team once about a subject with no test', () => {
    gate.notifyMissingTest('s_g', 'Physics', 'Secondary (Grades 9-10)', 'Meera');
    gate.notifyMissingTest('s_g', 'Physics', 'Secondary (Grades 9-10)', 'Meera');
    const notes = db.getNotificationsForUser('s_g', 'u_hr').filter((n) => n.kind === 'test_missing');
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe('No test for Physics');
  });

  it('sets a real subject, refuses General, and locks it once the written test is taken', () => {
    expect(assign.assignSubject('s_g', 'c_g', { subject: 'General' }).ok).toBe(false);
    expect(assign.assignSubject('s_g', 'c_g', { subject: 'All subjects' }).ok).toBe(false);
    const done = assign.assignSubject('s_g', 'c_g', { subject: 'biology', segment: 'Middle school (Grades 6–8)' });
    if (!done.ok) throw new Error(done.error);
    expect(done.candidate.applied_subject).toBe('Biology');
    expect(done.status).toEqual({ state: 'ready' });
    // The school's own subject, added by HR, is accepted too.
    expect(assign.assignSubject('s_g', 'c_g', { subject: 'sanskrit' })).toMatchObject({ ok: true });
    db.saveStageResult({ id: 'sr1', school_id: 's_g', candidate_id: 'c_g', stage_key: 'written_theory', stage_name: 'W', completed_at: 'x' } as StageResult);
    expect(assign.assignSubject('s_g', 'c_g', { subject: 'Biology' })).toMatchObject({ ok: false });
  });
});
