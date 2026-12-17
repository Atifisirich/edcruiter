import { NextRequest, NextResponse } from 'next/server';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { clearMeta, setMeta } from '@/lib/leadSourceStore';

/**
 * The school's Facebook Page (and optionally one lead form) whose lead ads feed its leads.
 *   POST   { school_id, page_id, form_id? }
 *   DELETE ?school_id=…
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);
    const result = setMeta(ctx.schoolId, String(body.page_id ?? ''), body.form_id ? String(body.form_id) : undefined);
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'LEAD_SOURCE_META_CONNECTED', resource: `Facebook page ${result.page_id}`, details: 'Connected a Facebook page for lead ads.' });
    return NextResponse.json({ meta: result });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the page.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    clearMeta(ctx.schoolId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not disconnect.' }, { status: 500 });
  }
}
