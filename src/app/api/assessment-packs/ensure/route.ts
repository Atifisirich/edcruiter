import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, authErrorResponse, requireCandidate } from '@/lib/auth';
import { candidateTestStatus, notifyMissingTest } from '@/lib/testGate';

/**
 * Whether the signed-in candidate's test is ready: "ready", "needs_subject" (they
 * have not chosen their subject yet) or "missing" (the school has no active test
 * for it, and its hiring team has been told). A candidate is never given another
 * subject's questions.
 *
 * It only says whether the test is ready. The questions themselves are sent
 * when the candidate starts each stage (see /api/stage-attempt), so nobody can
 * read the paper from this page before they sit it.
 */
export async function GET() {
  try {
    const session = await requireCandidate();
    assertSchoolActive(session.schoolId);
    const candidate = db.getCandidateById(session.schoolId, session.candidateId);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

    // No test is written on the spot: a subject with no active test waits for the school to create one.
    const status = candidateTestStatus(candidate);
    if (status.state === 'ready') return NextResponse.json({ state: 'ready' });
    if (status.state === 'needs_subject') return NextResponse.json({ state: 'needs_subject' });
    notifyMissingTest(candidate.school_id, status.subject, status.segment, candidate.name);
    return NextResponse.json({ state: 'missing' });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not prepare the test.' }, { status: 500 });
  }
}
