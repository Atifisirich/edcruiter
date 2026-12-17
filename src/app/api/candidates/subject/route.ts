import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { subjectChoices, testStatus } from '@/lib/testGate';
import { schoolSubject } from '@/lib/subjectAssign';
import { subjectListFor } from '@/lib/subjectCatalog';
import { assignSubject } from '@/lib/subjectAssign';
import { SEGMENT_CHOICES } from '@/lib/subjectSegments';

/**
 * Subjects for the hiring team.
 *   GET   ?school_id=…   the school's subjects with the grade levels it has an active test for, and its grade levels
 *   POST  ?school_id=…   { ids: string[], subject, segment? }  set the subject for several teachers at once
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId);
    const url = new URL(req.url);
    // ?subject=…&segment=… asks whether that choice has a test, without saving anything.
    const asked = url.searchParams.get('subject');
    return NextResponse.json({
      subjects: subjectListFor(school?.subjects),
      ready: subjectChoices(ctx.schoolId),
      segments: school?.segments?.length ? school.segments : SEGMENT_CHOICES,
      ...(asked !== null ? { status: testStatus(ctx.schoolId, schoolSubject(ctx.schoolId, asked) || asked, url.searchParams.get('segment') || undefined) } : {}),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the subjects.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 500) : [];
    if (!ids.length) return NextResponse.json({ error: 'Choose at least one teacher.' }, { status: 400 });
    let done = 0;
    const problems: string[] = [];
    for (const id of ids) {
      const r = assignSubject(ctx.schoolId, id, { subject: body.subject, segment: body.segment });
      if (r.ok) done++;
      else problems.push(r.error);
    }
    if (!done) return NextResponse.json({ error: problems[0] || 'Nothing was changed.' }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'CANDIDATE_SUBJECT_SET', resource: `${done} candidates`, details: `Test subject set to ${String(body.subject)} for ${done} teachers.` });
    return NextResponse.json({ updated: done, skipped: ids.length - done, first_problem: problems[0] ?? null });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not set the subject.' }, { status: 500 });
  }
}
