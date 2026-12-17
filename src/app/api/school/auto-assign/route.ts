import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { canOwn } from '@/lib/workspace';
import { assignUnassignedNow, isOpenCandidate, openLoad } from '@/lib/autoAssign';

/** The school's "assign new candidates automatically" setting. School admin only. */

const schoolIdParam = (req: NextRequest) => new URL(req.url).searchParams.get('school_id');

function view(schoolId: string) {
  const school = db.getSchoolById(schoolId);
  const setting = school?.auto_assign ?? { enabled: false, user_ids: [] as string[], paused_ids: [] as string[] };
  const candidates = db.getCandidatesBySchool(schoolId);
  const owned = db.getOwnerships(schoolId);
  const load = openLoad(candidates, owned);
  const ownedIds = new Set(owned.filter((o) => o.owner).map((o) => o.candidate_id));
  const staff = db.getUsersBySchool(schoolId)
    .filter((u) => canOwn(u.role))
    .map((u) => ({ id: u.id, name: u.name, role: u.role, open: load[u.id] ?? 0 }));
  return {
    enabled: !!setting.enabled,
    user_ids: setting.user_ids ?? [],
    paused_ids: setting.paused_ids ?? [],
    staff,
    unassigned: candidates.filter((c) => !ownedIds.has(c.id) && isOpenCandidate(c)).length,
  };
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(schoolIdParam(req), { minRole: 'SCHOOL_ADMIN' });
    return NextResponse.json(view(ctx.schoolId));
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the setting.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(schoolIdParam(req), { minRole: 'SCHOOL_ADMIN' });
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: 'Send the setting to save.' }, { status: 400 });
    const eligible = new Set(db.getUsersBySchool(ctx.schoolId).filter((u) => canOwn(u.role)).map((u) => u.id));
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && eligible.has(x)))] : []);
    const user_ids = ids(body.user_ids);
    const paused_ids = ids(body.paused_ids).filter((id) => user_ids.includes(id));
    const enabled = body.enabled === true;
    if (enabled && user_ids.filter((id) => !paused_ids.includes(id)).length === 0) {
      return NextResponse.json({ error: 'Pick at least one recruiter who is not paused.' }, { status: 400 });
    }
    const before = db.getSchoolById(ctx.schoolId)?.auto_assign;
    db.updateSchool(ctx.schoolId, { auto_assign: { enabled, user_ids, paused_ids, last_index: before?.last_index } });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'AUTO_ASSIGN_CHANGED',
      resource: 'Automatic assignment',
      details: `${enabled ? 'On' : 'Off'}; ${user_ids.length} in the rotation, ${paused_ids.length} paused.`,
    });
    return NextResponse.json(view(ctx.schoolId));
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the setting.' }, { status: 500 });
  }
}

/** Hands out everyone who has no recruiter yet. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(schoolIdParam(req), { minRole: 'SCHOOL_ADMIN' });
    const setting = db.getSchoolById(ctx.schoolId)?.auto_assign;
    if (!setting?.enabled) return NextResponse.json({ error: 'Switch automatic assignment on first.' }, { status: 400 });
    const result = assignUnassignedNow(ctx.schoolId);
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'AUTO_ASSIGN_RUN',
      resource: 'Automatic assignment',
      details: `Assigned ${result.assigned} unassigned candidates.`,
    });
    return NextResponse.json({ ...result, ...view(ctx.schoolId) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not assign the candidates.' }, { status: 500 });
  }
}
