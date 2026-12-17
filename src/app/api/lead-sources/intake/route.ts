import { NextRequest, NextResponse } from 'next/server';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { rotateIntake } from '@/lib/leadSourceStore';

/**
 * The school's key for the inbound-lead webhook.
 *   POST { school_id }   makes the key, or replaces it (the old key stops working at once)
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);
    const cfg = rotateIntake(ctx.schoolId);
    auditAsStaff(ctx, ctx.schoolId, { action: 'LEAD_INTAKE_KEY_CREATED', resource: 'Inbound lead webhook', details: 'Created or replaced the inbound lead key.' });
    return NextResponse.json({ intake: { secret: cfg.secret } });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not create the key.' }, { status: 500 });
  }
}
