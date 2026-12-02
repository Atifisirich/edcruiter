import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, auditAsStaff, requireStaff } from '@/lib/auth';
import { VIEW_AS_COOKIE, VIEW_AS_ROLES } from '@/lib/session';
import { roleDefFor } from '@/lib/roles';

/**
 * Support mode: the platform owner opening one school's hiring dashboard.
 *
 * A super admin can already act on any school by naming it; this records the
 * moment they step into a school's workspace (and out of it) in that school's
 * own activity log, so the school can see when Edcruiter looked at their data.
 *
 * `view_as` lets the owner see the workspace as one of the school's roles (school
 * admin, HR, subject head, principal, management), with that role's menu, pages
 * and limits. It is recorded too, and is cleared on exit.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireStaff();
    if (!ctx.isSuperAdmin) {
      return NextResponse.json({ error: 'Only the platform owner can use support mode.' }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const schoolId = typeof body.school_id === 'string' ? body.school_id.trim() : '';
    const school = schoolId ? db.getSchoolById(schoolId) : undefined;
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });

    const leaving = body.action === 'exit';
    const wanted = typeof body.view_as === 'string' ? body.view_as : '';
    if (!leaving && wanted && !(VIEW_AS_ROLES as readonly string[]).includes(wanted)) {
      return NextResponse.json({ error: 'That role cannot be previewed.' }, { status: 400 });
    }
    const viewAs = !leaving && wanted ? wanted : null;

    if (leaving || body.action !== 'view_as') {
      auditAsStaff(ctx, school.id, {
        action: leaving ? 'SUPPORT_MODE_EXITED' : 'SUPPORT_MODE_ENTERED',
        resource: `School: ${school.name}`,
        details: leaving
          ? `${ctx.user.name} (Edcruiter support) left this school's workspace.`
          : `${ctx.user.name} (Edcruiter support) opened this school's workspace in support mode.`
      });
    } else if (viewAs) {
      const label = roleDefFor(school, { role: viewAs as (typeof VIEW_AS_ROLES)[number], role_id: viewAs }).name;
      auditAsStaff(ctx, school.id, {
        action: 'SUPPORT_VIEW_AS',
        resource: `School: ${school.name}`,
        details: `${ctx.user.name} (Edcruiter support) viewed this school's workspace as ${label}.`
      });
    }

    const res = NextResponse.json({ success: true, school: { id: school.id, name: school.name }, view_as: viewAs });
    if (viewAs) {
      res.cookies.set(VIEW_AS_COOKIE, viewAs, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 8 });
    } else {
      res.cookies.set(VIEW_AS_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
    }
    return res;
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not start support mode.' }, { status: 500 });
  }
}
