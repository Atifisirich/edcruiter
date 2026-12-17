/**
 * Whether a candidate's test exists, before a link is sent or a test is started.
 * A teacher is only ever given the test for their own subject and grade level:
 * no subject chosen yet means they choose one first, and a subject with no
 * active test means nothing is sent and the hiring team is told to create one.
 * Server only.
 */

import { db } from './db';
import { findActivePack } from './ensurePack';
import { isUnresolvedSubject, matchSubject, subjectListFor } from './subjectCatalog';
import { normalizeSubject } from './subjectMatch';
import { segmentTier } from './questionBank';
import { isHiringTeam } from './permissions';
import type { Candidate } from './types';

export type TestStatus =
  | { state: 'needs_subject' }
  | { state: 'ready' }
  | { state: 'missing'; subject: string; segment: string; message: string };

export function testStatus(schoolId: string, subject: string | undefined, segment: string | undefined): TestStatus {
  if (isUnresolvedSubject(subject)) return { state: 'needs_subject' };
  const name = (subject || '').trim();
  if (findActivePack(schoolId, name, segment)) return { state: 'ready' };
  return {
    state: 'missing',
    subject: name,
    segment: segment || '',
    message: `There is no active test for ${name}${segment ? ` (${segment})` : ''} yet. Create one under AI tests and activate it first.`,
  };
}

export const candidateTestStatus = (c: Pick<Candidate, 'school_id' | 'applied_subject' | 'applied_segment'>) =>
  testStatus(c.school_id, c.applied_subject, c.applied_segment);

export interface SubjectChoice {
  subject: string;
  /** The grade levels this school has an active test for, in this subject. */
  segments: string[];
}

/** The subjects a teacher can pick: only those the school has an active test for, each with its grade levels. */
export function subjectChoices(schoolId: string): SubjectChoice[] {
  const school = db.getSchoolById(schoolId);
  const list = subjectListFor(school?.subjects);
  const bySubject = new Map<string, Set<string>>();
  for (const pack of db.getAssessmentPacksBySchool(schoolId)) {
    if (pack.status !== 'active') continue;
    const subject = matchSubject(pack.subject, list) || (isUnresolvedSubject(pack.subject) ? '' : pack.subject.trim());
    if (!subject) continue;
    const key = [...bySubject.keys()].find((k) => normalizeSubject(k) === normalizeSubject(subject)) ?? subject;
    (bySubject.get(key) ?? bySubject.set(key, new Set()).get(key)!).add(pack.segment);
  }
  return [...bySubject.entries()]
    .map(([subject, segments]) => ({ subject, segments: [...segments].sort((a, b) => ['primary', 'middle', 'secondary', 'senior'].indexOf(segmentTier(a)) - ['primary', 'middle', 'secondary', 'senior'].indexOf(segmentTier(b))) }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** Why a test link must not go to this candidate, or null when it can. A candidate with no subject yet chooses one when they open it. */
export function linkBlockReason(c: Pick<Candidate, 'school_id' | 'applied_subject' | 'applied_segment'>): string | null {
  const status = candidateTestStatus(c);
  return status.state === 'missing' ? status.message : null;
}

/** After someone is added or imported: if their subject has no active test, the hiring team is told (nothing is written automatically). */
export function notifyIfNoTest(c: Pick<Candidate, 'school_id' | 'name' | 'applied_subject' | 'applied_segment'>): void {
  const status = candidateTestStatus(c);
  if (status.state === 'missing') notifyMissingTest(c.school_id, status.subject, status.segment, c.name);
}

const told = new Map<string, number>();
const TELL_AGAIN_AFTER_MS = 6 * 60 * 60_000;

/** Tells the hiring team once in a while that a subject has no test, so a link is not simply lost. */
export function notifyMissingTest(schoolId: string, subject: string, segment: string, who?: string): void {
  const key = `${schoolId}|${normalizeSubject(subject)}|${segmentTier(segment)}`;
  const last = told.get(key);
  if (last && Date.now() - last < TELL_AGAIN_AFTER_MS) return;
  told.set(key, Date.now());
  const at = new Date().toISOString();
  for (const user of db.getUsersBySchool(schoolId)) {
    if (!isHiringTeam(user.role)) continue;
    db.addNotification({
      id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      school_id: schoolId,
      user_id: user.id,
      kind: 'test_missing',
      title: `No test for ${subject}`,
      body: `${who ? `${who} is waiting` : 'A teacher is waiting'} for the ${subject}${segment ? ` (${segment})` : ''} test, but the school has none active. Create an AI test for it and activate it.`,
      href: '/admin/tests',
      created_at: at,
    });
  }
}
