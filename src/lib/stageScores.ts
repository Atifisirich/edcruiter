/**
 * The one place a test stage becomes a number out of 100, and the one place the
 * stages are averaged. Every report, list and total uses these, so the same
 * candidate shows the same figures everywhere. Pure.
 *
 * Written test (stage 2) = the subject test, marked exactly from the multiple-
 * choice answers, and the lesson plan, marked by the AI, counted equally. A bad
 * or missing lesson plan lowers the mark; it never wipes out the subject test.
 * The other stages are the mean of the AI's dimension scores (each out of 10).
 */

import type { StageResult } from './types';
import { isSubjectDimension, parseWrittenSubmission } from './writtenAnswers';

type Scored = Pick<StageResult, 'ai_scores'> & Partial<Pick<StageResult, 'stage_key' | 'written_submission'>>;

/** How much each stage counts in a candidate's overall test average. Older stage keys are kept for records made before the current ones. */
export const STAGE_WEIGHTS: Record<string, number> = {
  written_theory: 0.34,
  lesson_plan: 0.34,
  micro_teaching_demo: 0.38,
  lesson_demo: 0.38,
  situational_scenario: 0.28,
  behavioural_assessment: 0.28,
  subject_quiz: 0.34,
};
const OTHER_STAGE_WEIGHT = 0.15;

const round = (n: number) => Math.round(n);

function mean100(dims: { score: unknown }[]): number | null {
  if (!dims.length) return null;
  return round((dims.reduce((sum, d) => sum + (Number(d.score) || 0), 0) / dims.length) * 10);
}

/** The subject test, exactly: how many of the multiple-choice questions were right. Null when there was none. */
export function subjectTest(result: Pick<StageResult, 'written_submission'>): { right: number; total: number; percent: number } | null {
  const mcqs = parseWrittenSubmission(result.written_submission)?.mcqs ?? [];
  if (!mcqs.length) return null;
  const right = mcqs.filter((m) => m.correct).length;
  return { right, total: mcqs.length, percent: round((right / mcqs.length) * 100) };
}

/** The lesson plan, out of 100, from the AI dimensions that are not about subject knowledge. Null when it was not marked. */
export function lessonPlanScore(result: Pick<StageResult, 'ai_scores'>): number | null {
  const dims = result.ai_scores?.scores ?? [];
  return mean100(dims.filter((d) => !isSubjectDimension(d.dimension)));
}

/** A stage that was set to zero because of misconduct stays at zero, whatever else was answered. */
function isMisconductZero(result: Pick<StageResult, 'ai_scores'>): boolean {
  return !!result.ai_scores?.scores?.some((d) => d.dimension === 'professional_conduct_and_integrity' && Number(d.score) === 0);
}

/** A stage's score out of 100, or null while it has not been marked. */
export function stageScore100(result?: Scored | null): number | null {
  const dims = result?.ai_scores?.scores;
  if (!result || !dims?.length) return null;
  if (result.stage_key !== 'written_theory' && result.stage_key !== 'lesson_plan') return mean100(dims);
  if (isMisconductZero(result)) return 0;

  const test = subjectTest(result);
  const lesson = lessonPlanScore(result);
  if (test && lesson !== null) return round((test.percent + lesson) / 2);
  if (test) return test.percent;
  return lesson ?? mean100(dims);
}

/** The weighted average of the stages that have a score. Null when none has. */
export function weightedAverage100(results: (Scored & Pick<StageResult, 'stage_key'>)[]): number | null {
  let total = 0;
  let weight = 0;
  for (const r of results) {
    const score = stageScore100(r);
    if (score === null) continue;
    const w = STAGE_WEIGHTS[r.stage_key] ?? OTHER_STAGE_WEIGHT;
    total += score * w;
    weight += w;
  }
  return weight ? Math.min(100, round(total / weight)) : null;
}
