/**
 * Setting a candidate's subject (and grade level), by the hiring team or by the
 * candidate themselves. The subject must be a real one from the school's list;
 * once the written test has been taken it is locked, because that test was set
 * for the subject at the time. Server only.
 */

import { db } from './db';
import { isUnresolvedSubject, matchSubject, subjectListFor } from './subjectCatalog';
import { candidateTestStatus, type TestStatus } from './testGate';
import type { Candidate } from './types';

export type AssignResult =
  | { ok: true; candidate: Candidate; status: TestStatus; changed: boolean }
  | { ok: false; error: string };

/** The school's own spelling of a subject it recognises, from a standard or custom one, or "". */
export function schoolSubject(schoolId: string, raw: unknown): string {
  const school = db.getSchoolById(schoolId);
  const list = subjectListFor(school?.subjects);
  // A subject the school already has an active test for counts too, even when it is not on its list.
  const fromTests = db.getAssessmentPacksBySchool(schoolId).filter((p) => p.status === 'active').map((p) => p.subject).filter((s) => !isUnresolvedSubject(s));
  return matchSubject(String(raw ?? ''), [...list, ...fromTests]);
}

export function assignSubject(schoolId: string, candidateId: string, input: { subject: unknown; segment?: unknown }): AssignResult {
  const candidate = db.getCandidateById(schoolId, candidateId);
  if (!candidate) return { ok: false, error: 'Candidate not found.' };
  const subject = schoolSubject(schoolId, input.subject);
  if (!subject) return { ok: false, error: 'Choose one of the school\'s subjects. "General" and "All subjects" are not subjects.' };

  const segment = typeof input.segment === 'string' && input.segment.trim() ? input.segment.trim().slice(0, 120) : candidate.applied_segment;
  const changed = subject !== candidate.applied_subject || segment !== candidate.applied_segment;

  if (changed && db.getStageResultsByCandidate(schoolId, candidateId).some((r) => r.stage_key === 'written_theory')) {
    return { ok: false, error: `${candidate.name} has already taken the written test as ${candidate.applied_subject}, so the subject cannot be changed now.` };
  }

  const saved = changed ? db.updateCandidate(schoolId, candidateId, { applied_subject: subject, applied_segment: segment, ...(candidate.needs_subject ? { needs_subject: false } : {}) }) ?? candidate : candidate;
  return { ok: true, candidate: saved, status: candidateTestStatus(saved), changed };
}
