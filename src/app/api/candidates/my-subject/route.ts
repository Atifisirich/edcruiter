import { NextRequest, NextResponse } from 'next/server';
import { assertSchoolActive, authErrorResponse, requireCandidate } from '@/lib/auth';
import { assignSubject } from '@/lib/subjectAssign';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * POST { subject, segment? }
 * A teacher who has not chosen their subject (or was sent a link before it was
 * known) chooses it here. It must be one of the school's subjects, and it is
 * locked once they have taken the written test.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await requireCandidate();
    assertSchoolActive(session.schoolId);
    const rl = checkRateLimit(req, 'my-subject', { max: 30, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Wait a while and try again.' }, { status: 429 });
    const body = await req.json().catch(() => ({}));
    const result = assignSubject(session.schoolId, session.candidateId, { subject: body.subject, segment: body.segment });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ subject: result.candidate.applied_subject, segment: result.candidate.applied_segment, status: result.status });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save your subject.' }, { status: 500 });
  }
}
