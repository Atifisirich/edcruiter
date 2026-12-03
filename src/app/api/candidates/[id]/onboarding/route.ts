import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { completeStep, progress, startOnboarding, undoStep, updateStep, type StepChanges } from '@/lib/onboarding';

/**
 * One joined teacher's onboarding checklist.
 *   GET   ?school_id                          { joined_at, onboarding | null, progress, template_ready }
 *   POST  { school_id }                       starts it from the school's checklist (a copy)
 *   PATCH { school_id, step_id, done, value?, note?, file_url? }
 * The hiring team and management may tick steps; reviewers cannot.
 */
const ACCESS = { anyOf: HIRING_TEAM, managementView: true };

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(req.nextUrl.searchParams.get('school_id'), ACCESS);
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Teacher not found.' }, { status: 404 });
    const school = db.getSchoolById(ctx.schoolId);
    return NextResponse.json({
      joined_at: candidate.joined_at ?? null,
      onboarding: candidate.onboarding ?? null,
      progress: progress(candidate.onboarding),
      template_ready: (school?.onboarding_template?.steps.length ?? 0) > 0,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load onboarding.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, ACCESS);
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Teacher not found.' }, { status: 404 });
    if (!candidate.joined_at) return NextResponse.json({ error: 'Mark the teacher as joined first.' }, { status: 400 });
    if (candidate.onboarding) return NextResponse.json({ error: 'Onboarding has already started for this teacher.' }, { status: 409 });
    const template = db.getSchoolById(ctx.schoolId)?.onboarding_template;
    if (!template || template.steps.length === 0) return NextResponse.json({ error: 'Set up the onboarding checklist first.' }, { status: 400 });
    const onboarding = startOnboarding(template, candidate.joined_at);
    db.updateCandidate(ctx.schoolId, id, { onboarding });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'ONBOARDING_STARTED',
      resource: `Candidate: ${candidate.name}`,
      details: `Onboarding started with ${onboarding.steps.length} steps.`,
    });
    return NextResponse.json({ onboarding, progress: progress(onboarding) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not start onboarding.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, ACCESS);
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Teacher not found.' }, { status: 404 });
    const current = candidate.onboarding;
    if (!current) return NextResponse.json({ error: 'Onboarding has not started for this teacher.' }, { status: 400 });
    const stepId = typeof body.step_id === 'string' ? body.step_id : '';
    const step = current.steps.find((s) => s.id === stepId);
    if (!step) return NextResponse.json({ error: 'That step is not on this checklist.' }, { status: 404 });

    const changes: StepChanges = {};
    if (typeof body.value === 'string') changes.value = body.value;
    if (typeof body.note === 'string') changes.note = body.note;
    if (typeof body.file_url === 'string') changes.file_url = body.file_url;

    const by = { id: ctx.user.id, name: ctx.user.name };
    let next = current;
    let action = 'ONBOARDING_STEP_UPDATED';
    if (body.done === true && !step.done_at) { next = completeStep(current, stepId, by, undefined, changes)!; action = 'ONBOARDING_STEP_DONE'; }
    else if (body.done === false && step.done_at) { next = updateStep(undoStep(current, stepId)!, stepId, changes)!; action = 'ONBOARDING_STEP_UNDONE'; }
    else next = updateStep(current, stepId, changes)!;

    db.updateCandidate(ctx.schoolId, id, { onboarding: next });
    auditAsStaff(ctx, ctx.schoolId, {
      action,
      resource: `Candidate: ${candidate.name}`,
      details: `${step.title}${action === 'ONBOARDING_STEP_DONE' ? ' done' : action === 'ONBOARDING_STEP_UNDONE' ? ' marked not done' : ' updated'}.`,
    });
    if (next.completed_at && !current.completed_at) {
      auditAsStaff(ctx, ctx.schoolId, {
        action: 'ONBOARDED',
        resource: `Candidate: ${candidate.name}`,
        details: `Onboarded: all ${next.steps.length} steps done.`,
      });
    }
    return NextResponse.json({ onboarding: next, progress: progress(next) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save that step.' }, { status: 500 });
  }
}
