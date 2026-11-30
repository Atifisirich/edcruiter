/**
 * The teacher's own sign-in: a signed httpOnly cookie, kept apart from the
 * staff session and the candidate session. Server only.
 *
 * The token carries a fingerprint of the password it was issued under, so
 * changing the password (or deleting the account) signs every browser out.
 */
import type { NextRequest, NextResponse } from 'next/server';
import { passwordFingerprint } from '../accountService';
import {
  CANDIDATE_COOKIE,
  createCandidateToken,
  createPurposeToken,
  readCandidateToken,
  readPurposeToken,
  SESSION_MAX_AGE_SEC,
  sessionCookieOptions,
  type CandidateSession,
} from '../session';
import type { Teacher, TeacherStore } from './types';

export const TEACHER_COOKIE = 'edcruiter_teacher';
const PURPOSE = 'teacher_session';
const CANDIDATE_MAX_AGE_SEC = 60 * 60 * 24 * 3;

export function createTeacherToken(teacher: Pick<Teacher, 'id' | 'password_hash'>): string {
  return createPurposeToken(PURPOSE, { tid: teacher.id, pf: passwordFingerprint(teacher.password_hash) }, SESSION_MAX_AGE_SEC);
}

export function setTeacherCookie(res: NextResponse, teacher: Pick<Teacher, 'id' | 'password_hash'>): void {
  res.cookies.set(TEACHER_COOKIE, createTeacherToken(teacher), sessionCookieOptions());
}

export function clearTeacherCookie(res: NextResponse): void {
  res.cookies.set(TEACHER_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
}

/** The signed-in teacher, or null when there is no cookie, it is forged or old, or the account has changed. */
export async function teacherFromRequest(req: NextRequest, store: TeacherStore): Promise<Teacher | null> {
  const data = readPurposeToken(req.cookies.get(TEACHER_COOKIE)?.value, PURPOSE);
  if (!data?.tid) return null;
  const teacher = await store.getTeacherById(data.tid);
  if (!teacher || passwordFingerprint(teacher.password_hash) !== data.pf) return null;
  return teacher;
}

/** The application this browser has opened by its own link, if any. */
export function candidateSessionOf(req: NextRequest): CandidateSession | null {
  return readCandidateToken(req.cookies.get(CANDIDATE_COOKIE)?.value);
}

export function setCandidateCookie(res: NextResponse, candidate: { id: string; school_id: string }): void {
  res.cookies.set(CANDIDATE_COOKIE, createCandidateToken({ cid: candidate.id, school_id: candidate.school_id }), {
    ...sessionCookieOptions(),
    maxAge: CANDIDATE_MAX_AGE_SEC,
  });
}

export function clearCandidateCookie(res: NextResponse): void {
  res.cookies.set(CANDIDATE_COOKIE, '', { ...sessionCookieOptions(), maxAge: 0 });
}
