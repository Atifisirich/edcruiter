import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AIScoringContract, Candidate, School, StageResult } from './types';

const marked = vi.fn(async () => {
  await new Promise((r) => setTimeout(r, 30));
  return { stage: 'written_theory', scoring_mode: 'gemini', scores: [
    { dimension: 'subject_depth', score: 8, justification: '', pedagogical_benchmark: '' },
    { dimension: 'lesson_design', score: 6, justification: '', pedagogical_benchmark: '' },
  ] } as AIScoringContract;
});
vi.mock('./aiScoringEngine', async (importOriginal) => ({ ...(await importOriginal<typeof import('./aiScoringEngine')>()), evaluateStageWithAIAsync: marked }));

const q = (n: number) => `Q: Pick the word: 'You will not pass ______ you practise.' (${n})\nSelected: unless\nKey: unless (Correct)`;
const LESSON = 'Warm-up and objective, then I explain with live demos and check understanding with random students, with picture clues for weaker students and a short story task for stronger ones. '.repeat(2);

describe('marking wrongly zeroed written tests again', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('./db').db;
  let repair: typeof import('./scoreRepair');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('./db'));
    repair = await import('./scoreRepair');
    db.createSchool({ id: 's_fix', name: 'Fix School', code: 'FIX', primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as School);
    // A candidate has one result per stage, so two zeroed tests need two candidates.
    for (const [id, candidate] of [['sr_a', 'c_one'], ['sr_b', 'c_two']]) {
      db.createCandidate({ id: candidate, school_id: 's_fix', name: candidate, applied_subject: 'English', applied_segment: 'Primary' } as Candidate);
      db.saveStageResult({
        id, school_id: 's_fix', candidate_id: candidate, stage_key: 'written_theory', stage_name: '2. Written', completed_at: '2026-12-01T00:00:00Z',
        written_submission: `MCQ TEST\n\n${q(1)}\n\n${q(2)}\n\n--- LESSON PLAN ---\n${LESSON}`,
        ai_scores: { stage: 'written_theory', scores: [
          { dimension: 'content_quality_and_rigor', score: 0, justification: 'INSUFFICIENT SUBMISSION', pedagogical_benchmark: '' },
          { dimension: 'pedagogical_relevance', score: 0, justification: '', pedagogical_benchmark: '' },
        ] },
      } as StageResult);
    }
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('marks each test once, even when two visits overlap', async () => {
    const counts = await Promise.all([repair.repairFalseZeroScores('s_fix'), repair.repairFalseZeroScores('s_fix')]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2);
    expect(marked).toHaveBeenCalledTimes(2);
    expect(db.getAuditLogs?.('s_fix')?.filter((l) => l.action === 'STAGE_RESCORED').length ?? 2).toBe(2);
    for (const r of db.getStageResultsBySchool('s_fix')) {
      expect(r.scoring_status).toBe('done');
      expect(repair.needsScoreRepair(r)).toBe(false);
    }
    // A later visit finds nothing to do.
    expect(await repair.repairFalseZeroScores('s_fix')).toBe(0);
    expect(marked).toHaveBeenCalledTimes(2);
  });
});
