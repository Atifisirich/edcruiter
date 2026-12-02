/**
 * Puts right the written tests that were wrongly marked zero before the scoring
 * rules were fixed: a blank "______" in a multiple-choice question was read as
 * keyboard mashing, and a word like "inadequate" in the model's own explanation
 * wiped every dimension. Each such stage is marked again, once. Server only.
 */

import { db } from './db';
import { candidateOwnWriting, evaluateStageWithAIAsync, scanMisconductAndRefusal } from './aiScoringEngine';
import { parseWrittenSubmission } from './writtenAnswers';
import type { AIScoringContract, StageResult } from './types';

type Marked = AIScoringContract & { rescored_at?: string };

/** An all-zero written test that is not a real misconduct case and has not been marked again. */
export function needsScoreRepair(result: Pick<StageResult, 'stage_key' | 'ai_scores' | 'written_submission' | 'transcript'>): boolean {
  if (result.stage_key !== 'written_theory') return false;
  const ai = result.ai_scores as Marked | undefined;
  const dims = ai?.scores;
  if (!dims?.length || ai?.rescored_at) return false;
  if (!dims.every((d) => Number(d.score) === 0)) return false;
  // Real misconduct is its own dimension; those zeros are deliberate.
  if (dims.some((d) => d.dimension === 'professional_conduct_and_integrity')) return false;
  const text = result.written_submission || '';
  const parsed = parseWrittenSubmission(text);
  // Something to mark: answered questions or a lesson plan of some length.
  if (!parsed || (!parsed.mcqs.length && parsed.lessonPlan.split(/\s+/).filter(Boolean).length < 30)) return false;
  return !scanMisconductAndRefusal(candidateOwnWriting(text, result.transcript || '')).isMisconduct;
}

const running = new Set<string>();

/** Marks a school's wrongly zeroed written tests again. A few at a time; the rest wait for the next visit. */
export async function repairFalseZeroScores(schoolId: string, limit = 3): Promise<number> {
  const pending = db.getStageResultsBySchool(schoolId).filter((r) => needsScoreRepair(r) && !running.has(r.id)).slice(0, limit);
  let fixed = 0;
  for (const queued of pending) {
    // Another visit may have started or finished this one while this loop was waiting on an earlier test.
    if (running.has(queued.id)) continue;
    running.add(queued.id);
    const result = db.getStageResultsByCandidate(schoolId, queued.candidate_id).find((r) => r.id === queued.id);
    if (!result || !needsScoreRepair(result)) { running.delete(queued.id); continue; }
    try {
      const candidate = db.getCandidateById(schoolId, result.candidate_id);
      if (!candidate) continue;
      const school = db.getSchoolById(schoolId);
      const ai = await evaluateStageWithAIAsync({
        stage: result.stage_key,
        candidateName: candidate.name,
        appliedSubject: candidate.applied_subject,
        appliedSegment: candidate.applied_segment,
        submissionText: result.written_submission || '',
        transcript: result.transcript || '',
        media_url: result.media_url,
        rubric: db.getRubricsBySchool(schoolId).find((r) => r.stage_key === result.stage_key || r.subject === candidate.applied_subject),
        questionnaire: db.getQuestionnairesBySchool(schoolId, candidate.applied_subject, candidate.applied_segment),
        hrPolicies: db.getHRPoliciesBySchool(schoolId),
        curriculumGuidelines: school?.curriculum_guidelines,
        priorStageResults: db.getStageResultsByCandidate(schoolId, candidate.id),
      });
      if (!ai.scores?.length) continue;
      const now = new Date().toISOString();
      db.saveStageResult({ ...result, ai_scores: { ...ai, rescored_at: now } as Marked, scoring_status: 'done' });
      db.addAuditLog({
        id: `audit_${Date.now()}_rescored_${result.id}`,
        school_id: schoolId,
        actor_id: 'system',
        actor_name: 'Edcruiter',
        actor_role: 'SCHOOL_ADMIN',
        action: 'STAGE_RESCORED',
        resource: `Stage: ${result.stage_name}`,
        details: `${candidate.name}'s written test was marked 0 by a faulty check and has been marked again.`,
        timestamp: now,
      });
      fixed++;
    } catch (error) {
      // Left as it was; the next visit tries again.
      console.error('Could not mark a written test again:', error);
    } finally {
      running.delete(result.id);
    }
  }
  return fixed;
}
