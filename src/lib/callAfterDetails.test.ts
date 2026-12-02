import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Candidate, School, StageResult } from './types';

/** An online applicant is called after stage 1, so that stage must not cancel their planned call. */
describe('a call planned after the details stage', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let svc: typeof import('./screeningCallService');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-details-'));
    process.chdir(dir);
    vi.stubEnv('SARVAM_API_KEY', '');
    vi.resetModules();
    ({ db } = await import('./db'));
    svc = await import('./screeningCallService');
    db.createSchool({ id: 's_call', name: 'Call School', code: 'CALL', status: 'active', branches: [], primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as unknown as School);
  });
  afterAll(() => {
    process.chdir(cwd);
    vi.unstubAllEnvs();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  async function planned(id: string, flag: Candidate['call_after_details'], stages: StageResult['stage_key'][]) {
    const candidate = {
      id, school_id: 's_call', name: id, email: `${id}@x.in`, phone: '9000000111', applied_subject: 'Mathematics', applied_segment: 'Middle School (Grades 6-8)',
      languages: [], status: 'in_progress', created_at: new Date().toISOString(), ...(flag ? { call_after_details: flag } : {}),
    } as unknown as Candidate;
    db.createCandidate(candidate);
    for (const stage_key of stages) {
      db.saveStageResult({ id: `sr_${id}_${stage_key}`, school_id: 's_call', candidate_id: id, stage_key, stage_name: stage_key, completed_at: new Date().toISOString() } as StageResult);
    }
    const r = await svc.startScreeningCall('s_call', candidate, { requestedBy: 'Test', trigger: 'auto', appUrl: 'http://localhost', at: new Date(Date.now() + 3_600_000) });
    if (!r.ok) throw new Error(r.error);
    return r.call.id;
  }

  it('is still made when only stage 1 is done, and dropped once the test has really started', async () => {
    const afterDetails = await planned('online', 'queued', ['identity_verification']);
    const startedTest = await planned('further', 'queued', ['identity_verification', 'written_theory']);
    const other = await planned('other', undefined, ['identity_verification']);
    await svc.runScreeningSweep(new Date(Date.now() + 7_200_000));
    expect(db.getScreeningCall(afterDetails)?.status).not.toBe('skipped');
    expect(db.getScreeningCall(startedTest)?.status).toBe('skipped');
    expect(db.getScreeningCall(other)?.status).toBe('skipped');
  });
});
