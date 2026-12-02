import { describe, expect, it } from 'vitest';
import { candidateOwnWriting, checkContentQuality, evaluateStageWithAIAsync } from './aiScoringEngine';
import { candidateScores } from './candidateResults';
import { needsScoreRepair } from './scoreRepair';
import { lessonPlanScore, stageScore100, subjectTest, weightedAverage100 } from './stageScores';
import type { AIScoringContract, StageResult } from './types';

/** A written test as it is stored: marked multiple-choice answers, then the lesson plan. */
function written(right: number, wrong: number, lesson: string): string {
  const q = (n: number, ok: boolean) => `Q: Choose the word to complete: 'You will not pass the exam ______ you practise regularly.' (${n})\nSelected: unless\nKey: unless (${ok ? 'Correct' : 'Incorrect'})`;
  const blocks = [
    ...Array.from({ length: right }, (_, i) => q(i + 1, true)),
    ...Array.from({ length: wrong }, (_, i) => q(right + i + 1, false)),
  ];
  return `MCQ TEST\n\n${blocks.join('\n\n')}\n\n--- LESSON PLAN ---\n${lesson}`;
}

const LESSON = 'Warm-up with a short quiz on prepositions and the objective for the lesson, then I explain static and movement prepositions with live demos. '
  + 'Pairs make three sentences each, I check understanding with random students, weaker students get picture clues and stronger students write a short story. '
  + 'Students often confuse on with onto, and I fix this with movement demos.';

const dims = (...scores: [string, number][]): AIScoringContract['scores'] =>
  scores.map(([dimension, score]) => ({ dimension, score, justification: '', pedagogical_benchmark: '' }));

const result = (stage_key: string, ai: [string, number][], written_submission?: string): StageResult => ({
  id: `sr_${stage_key}`, school_id: 's', candidate_id: 'c', stage_key, stage_name: stage_key, completed_at: '2026-12-01T00:00:00Z',
  written_submission, ai_scores: { stage: stage_key, scores: dims(...ai) } as AIScoringContract,
} as StageResult);

describe('the written test mark', () => {
  it('counts the exact subject test and the lesson plan equally', () => {
    const r = result('written_theory', [['subject_depth', 5], ['lesson_design', 7]], written(29, 1, LESSON));
    expect(subjectTest(r)).toEqual({ right: 29, total: 30, percent: 97 });
    expect(lessonPlanScore(r)).toBe(70);
    expect(stageScore100(r)).toBe(84);
  });

  it('never wipes out the subject test because the lesson plan scored zero', () => {
    const r = result('written_theory', [['subject_depth', 0], ['lesson_design', 0]], written(29, 1, LESSON));
    expect(stageScore100(r)).toBe(49);
  });

  it('keeps a misconduct zero at zero', () => {
    const r = result('written_theory', [['professional_conduct_and_integrity', 0], ['subject_competency_and_rigor', 0]], written(29, 1, LESSON));
    expect(stageScore100(r)).toBe(0);
  });

  it('is not shown as a mark until the AI has marked the stage', () => {
    const r = { ...result('written_theory', [], written(20, 10, LESSON)), ai_scores: undefined } as StageResult;
    expect(stageScore100(r)).toBeNull();
  });

  it('averages the other stages from their dimensions', () => {
    expect(stageScore100(result('micro_teaching_demo', [['teaching_delivery', 7], ['student_engagement', 8]]))).toBe(75);
  });

  it('weights the stages the same way everywhere', () => {
    const rs = [
      result('written_theory', [['subject_depth', 5], ['lesson_design', 7]], written(29, 1, LESSON)),
      result('micro_teaching_demo', [['teaching_delivery', 6], ['student_engagement', 6]]),
      result('situational_scenario', [['situational_judgment', 8], ['student_empathy', 8]]),
    ];
    // (84 x 0.34 + 60 x 0.38 + 80 x 0.28) / 1.00
    expect(weightedAverage100(rs)).toBe(74);
    expect(weightedAverage100([])).toBeNull();
  });

  it('shows the candidate the same subject test and lesson plan marks', () => {
    const rs = [
      result('identity_verification', []),
      result('written_theory', [['subject_depth', 5], ['lesson_design', 7]], written(29, 1, LESSON)),
      result('micro_teaching_demo', [['teaching_delivery', 6], ['student_engagement', 6]]),
      result('situational_scenario', [['situational_judgment', 8], ['student_empathy', 8]]),
      result('hr_policy_briefing', []),
    ];
    const scores = candidateScores(rs)!;
    expect(scores.find((s) => s.key === 'subject_test')).toMatchObject({ score: 97, detail: '29 of 30 correct' });
    expect(scores.find((s) => s.key === 'lesson_plan')?.score).toBe(70);
  });
});

describe('what counts as the candidate\'s own writing', () => {
  it('leaves out the system\'s questions, blanks and options', () => {
    const own = candidateOwnWriting(written(2, 1, LESSON));
    expect(own).toContain('movement demos');
    expect(own).not.toContain('______');
    expect(own).not.toContain('Selected');
  });

  it('does not call a blank, a dotted line or a dash rule gibberish', () => {
    expect(checkContentQuality(`Fill the blank: exam ______ you practise. ${LESSON} ......... ---------`).isGibberish).toBe(false);
  });

  it('does not call an ordinary word like "nothing" in a real lesson plan a placeholder', () => {
    expect(checkContentQuality(`${LESSON} I know nothing is wasted when students try again.`).isGibberish).toBe(false);
  });

  it('still catches keyboard mashing, an empty answer and a bare placeholder', () => {
    expect(checkContentQuality('aaaaaaaaaaaa bbbbbbbbbb cccccccccc').isGibberish).toBe(true);
    expect(checkContentQuality('ok').isGibberish).toBe(true);
    expect(checkContentQuality('nothing to say really').isGibberish).toBe(true);
  });
});

describe('marking a written test with the blank in a question (the 0 out of 100 case)', () => {
  it('scores the lesson plan and the subject test instead of zero', async () => {
    const ai = await evaluateStageWithAIAsync({
      stage: 'written_theory', candidateName: 'A', appliedSubject: 'English', appliedSegment: 'Primary',
      submissionText: written(29, 1, LESSON),
    });
    expect(ai.scores.length).toBeGreaterThan(0);
    expect(ai.scores.some((s) => s.score > 0)).toBe(true);
    expect(stageScore100(result('written_theory', ai.scores.map((s) => [s.dimension, s.score]), written(29, 1, LESSON)))).toBeGreaterThan(60);
  });

  it('keeps the subject test when the lesson plan is empty', async () => {
    const ai = await evaluateStageWithAIAsync({
      stage: 'written_theory', candidateName: 'A', appliedSubject: 'English', appliedSegment: 'Primary',
      submissionText: written(29, 1, ''),
    });
    const r = result('written_theory', ai.scores.map((s) => [s.dimension, s.score]), written(29, 1, ''));
    expect(ai.overall_flag).toBe('needs_review');
    expect(stageScore100(r)).toBe(49);
  });
});

describe('finding written tests that were wrongly marked zero', () => {
  const zeroed = (extra: Partial<StageResult> = {}, dimNames: [string, number][] = [['content_quality_and_rigor', 0], ['pedagogical_relevance', 0]]) =>
    ({ ...result('written_theory', dimNames, written(29, 1, LESSON)), ...extra }) as StageResult;

  it('picks up an all-zero written test that had a real lesson plan', () => {
    expect(needsScoreRepair(zeroed())).toBe(true);
  });

  it('leaves a deliberate misconduct zero alone', () => {
    expect(needsScoreRepair(zeroed({}, [['professional_conduct_and_integrity', 0], ['subject_competency_and_rigor', 0]]))).toBe(false);
  });

  it('leaves alone a test that is marked, was marked again, or has nothing to mark', () => {
    expect(needsScoreRepair(zeroed({}, [['subject_depth', 5], ['lesson_design', 0]]))).toBe(false);
    const again = zeroed();
    again.ai_scores = { ...again.ai_scores!, rescored_at: '2026-12-02T00:00:00Z' } as AIScoringContract;
    expect(needsScoreRepair(again)).toBe(false);
    expect(needsScoreRepair({ ...zeroed(), written_submission: 'MCQ TEST\n\n--- LESSON PLAN ---\nok' })).toBe(false);
  });

  it('leaves alone a lesson plan that really was abusive', () => {
    expect(needsScoreRepair(zeroed({ written_submission: written(10, 20, 'This is fucking stupid and I refuse to write a lesson plan for you.') }))).toBe(false);
  });
});
