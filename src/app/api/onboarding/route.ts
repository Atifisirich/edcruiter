import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { progress, statusOf } from '@/lib/onboarding';

/**
 * The onboarding board: every teacher marked joined, with their checklist and progress.
 *   GET ?school_id → { template_ready, teachers: [{ id, name, subject, segment, campus, joined_at, status, onboarding, progress }] }
 */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(req.nextUrl.searchParams.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    const branches = new Map((school.branches ?? []).map((b) => [b.id, b.name]));
    const now = new Date();
    const teachers = db
      .getCandidatesBySchool(ctx.schoolId, { leads: 'include', notResponding: 'include' })
      .filter((c) => !!c.joined_at)
      .sort((a, b) => (b.joined_at ?? '').localeCompare(a.joined_at ?? ''))
      .map((c) => ({
        id: c.id,
        name: c.name,
        subject: c.applied_subject,
        segment: c.applied_segment,
        campus: branches.get(c.target_branch_id) ?? '',
        joined_at: c.joined_at!,
        status: statusOf(c),
        onboarding: c.onboarding ?? null,
        progress: progress(c.onboarding, now),
      }));
    return NextResponse.json({ template_ready: (school.onboarding_template?.steps.length ?? 0) > 0, teachers });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load onboarding.' }, { status: 500 });
  }
}
