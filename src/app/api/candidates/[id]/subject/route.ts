import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { assignSubject } from '@/lib/subjectAssign';

/**
 * POST ?school_id=…  { subject, segment? }
 * The hiring team sets which subject and grade level this teacher is tested in.
 * Answers with whether the school has an active test for it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const before = db.getCandidateById(ctx.schoolId, id);
    const result = assignSubject(ctx.schoolId, id, { subject: body.subject, segment: body.segment });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    if (result.changed) {
      auditAsStaff(ctx, ctx.schoolId, {
        action: 'CANDIDATE_SUBJECT_SET',
        resource: `Candidate: ${result.candidate.name}`,
        details: `Test subject set to ${result.candidate.applied_subject} (${result.candidate.applied_segment}); it was ${before?.applied_subject || 'blank'}.`,
      });
    }
    return NextResponse.json({ subject: result.candidate.applied_subject, segment: result.candidate.applied_segment, status: result.status });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not set the subject.' }, { status: 500 });
  }
}
