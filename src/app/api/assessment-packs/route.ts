import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { AssessmentPack } from '@/lib/types';
import { generateAssessmentPackData } from '@/lib/assessmentPackGenerator';
import { sanitizeForCandidate, savePackWithRubrics } from '@/lib/ensurePack';
import { authErrorResponse, auditAsStaff, requireCandidate, requireSchoolAccess, AuthError, assertSchoolActive } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';

export async function GET(req: NextRequest) {
  try {
    const schoolId = new URL(req.url).searchParams.get('school_id');
    if (!schoolId) return NextResponse.json({ error: 'school_id is required' }, { status: 400 });

    try {
      const candidate = await requireCandidate();
      if (candidate.schoolId !== schoolId) throw new AuthError('Not your school.', 403);
      // A candidate's own questions come from /ensure. The school's full list never carries questions to a candidate.
      const packs = db.getAssessmentPacksBySchool(schoolId).map((p) => ({ ...sanitizeForCandidate(p), mcqs: [] }));
      return NextResponse.json({ packs });
    } catch {
      const ctx = await requireSchoolAccess(schoolId);
      return NextResponse.json({ packs: db.getAssessmentPacksBySchool(ctx.schoolId) });
    }
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Failed to load assessment packs' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);

    const rl = checkRateLimit(req, 'assessment-pack-generate', { max: 15, windowMs: 60 * 60_000 });
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Generation limit reached for this hour.' }, { status: 429 });
    }

    // The subject can be typed freely ("Other"), and it goes into the AI prompt,
    // so keep it to one short plain line.
    const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
    const subject = text(body.subject, 60) || 'Physics';
    const segment = text(body.segment, 80) || 'Primary (Grades 1–5)';
    const board = text(body.board, 60) || 'CBSE';
    const save = body.save !== false;

    const data = await generateAssessmentPackData({ subject, segment, board });
    const pack: AssessmentPack = save
      ? savePackWithRubrics(ctx.schoolId, data, 'draft', body.title)
      : { id: `pack_${Date.now()}`, ...data, school_id: ctx.schoolId, title: body.title || data.title, status: 'draft', created_at: new Date().toISOString() };

    auditAsStaff(ctx, ctx.schoolId, {
      action: 'ASSESSMENT_PACK_GENERATED',
      resource: `Assessment pack: ${subject} / ${segment}`,
      details: `Generated ${pack.mcqs.length} MCQs and 3 stage rubrics.`
    });

    return NextResponse.json({ success: true, pack });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to generate test' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    const existing = db.getAssessmentPackById(body.id);
    if (!existing) return NextResponse.json({ error: 'Pack not found' }, { status: 404 });
    const ctx = await requireSchoolAccess(existing.school_id, { minRole: 'SCHOOL_ADMIN', managementView: true });

    // Only the status changes here. Edits to the questions and tasks go through /api/assessment-packs/[id].
    const status = body.updates?.status ?? body.status;
    if (status !== 'draft' && status !== 'active' && status !== 'archived') {
      return NextResponse.json({ error: 'Choose draft, active or archived.' }, { status: 400 });
    }
    const updated = db.updateAssessmentPack(body.id, { status });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'ASSESSMENT_PACK_UPDATED',
      resource: `Assessment pack: ${body.id}`,
      details: `Set the test to ${status}.`
    });
    return NextResponse.json({ pack: updated });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Failed to update pack' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
    const existing = db.getAssessmentPackById(id);
    if (!existing) return NextResponse.json({ error: 'Test not found' }, { status: 404 });
    const ctx = await requireSchoolAccess(existing.school_id, { minRole: 'SCHOOL_ADMIN', capability: 'delete' });

    const ok = db.deleteAssessmentPack(id);
    if (!ok) return NextResponse.json({ error: 'Test not found' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'ASSESSMENT_PACK_DELETED',
      resource: `Assessment pack: ${id}`,
      details: 'Deleted assessment pack.'
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Failed to delete test' }, { status: 500 });
  }
}
