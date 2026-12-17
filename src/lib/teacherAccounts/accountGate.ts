import type { Candidate } from '../types';

/**
 * Whether a person must sign in or create their Edcruiter teacher account
 * before the test opens for them.
 *
 * Only people who have not begun are asked: anyone with a stage result, a
 * stage attempt or a spoken interview under way is already mid-test and is
 * never locked out. `startedStages` is the number of stage results plus
 * stage attempts on file for them.
 */
export function needsAccount(
  candidate: Pick<Candidate, 'ai_interview'> | null | undefined,
  hasAccountLink: boolean,
  startedStages: number,
): boolean {
  if (!candidate) return false;
  if (hasAccountLink) return false;
  if (startedStages > 0) return false;
  const ai = candidate.ai_interview?.status;
  if (ai === 'in_progress' || ai === 'completed') return false;
  return true;
}
