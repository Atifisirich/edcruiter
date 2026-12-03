import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';
import { DEFAULT_STEPS, cleanSteps } from '@/lib/onboarding';
import { generateChecklist } from '@/lib/onboardingAi';
import type { OnboardingTemplate } from '@/lib/types';

/**
 * The school's onboarding checklist.
 *   GET  ?school_id                    { template | null, default_steps, ai_available }
 *   PUT  { school_id, prompt?, steps } saves it (school admin; management with the 'settings' permission)
 *   POST { school_id, prompt }         { steps, source: 'ai' | 'default', note? } a draft, not saved
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(req.nextUrl.searchParams.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    return NextResponse.json({ template: school.onboarding_template ?? null, default_steps: DEFAULT_STEPS, ai_available: !!process.env.GEMINI_API_KEY });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the checklist.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: ['SCHOOL_ADMIN'], capability: 'settings' });
    const steps = cleanSteps(body.steps);
    if (steps.length === 0) return NextResponse.json({ error: 'Add at least one step with a name.' }, { status: 400 });
    const template: OnboardingTemplate = {
      steps,
      updated_at: new Date().toISOString(),
      updated_by: { id: ctx.user.id, name: ctx.user.name },
    };
    const promptText = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 3000) : '';
    if (promptText) template.prompt = promptText;
    const updated = db.updateSchool(ctx.schoolId, { onboarding_template: template });
    if (!updated) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'ONBOARDING_CHECKLIST_SAVED',
      resource: 'Onboarding checklist',
      details: `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}: ${steps.map((s) => s.title).join('; ').slice(0, 500)}`,
    });
    return NextResponse.json({ template });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the checklist.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: ['SCHOOL_ADMIN'], capability: 'settings' });
    assertSchoolActive(ctx.schoolId);
    const description = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (description.length < 10) return NextResponse.json({ error: 'Write a few lines about what happens when a teacher joins.' }, { status: 400 });
    const rl = checkRateLimit(req, 'onboarding-checklist', { max: 20, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many tries this hour. Edit the steps by hand, or try later.' }, { status: 429 });
    const school = db.getSchoolById(ctx.schoolId);
    const draft = await generateChecklist({ description, schoolName: school?.name ?? '' });
    return NextResponse.json(draft);
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not make the checklist.' }, { status: 500 });
  }
}
