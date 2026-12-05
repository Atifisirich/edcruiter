import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';
import { decodeLogo, logoPath, parseLogo } from '@/lib/schoolLogo';

/**
 * The school's logo (see schoolLogo.ts).
 *   GET                      the picture, to anyone: it is on letters, emails and the public school page
 *   PUT { logo: dataUrl }    HR or the school admin sets a new logo
 *   DELETE                   HR or the school admin removes it
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = checkRateLimit(req, 'school-logo', { max: 600, windowMs: 10 * 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many requests.' }, { status: 429 });
  const { id } = await params;
  const logo = decodeLogo(db.getSchoolById(id)?.logo_data);
  if (!logo) return NextResponse.json({ error: 'No logo' }, { status: 404 });
  return new NextResponse(new Uint8Array(logo.bytes), {
    headers: {
      'Content-Type': logo.mime,
      'X-Content-Type-Options': 'nosniff',
      // The link changes when the logo does, so a copy can be kept for a day.
      'Cache-Control': 'public, max-age=86400',
    },
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(id, { anyOf: HIRING_TEAM });
    assertSchoolActive(ctx.schoolId);
    const body = await req.json().catch(() => ({}));
    const parsed = parseLogo(body.logo);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const school = db.updateSchool(ctx.schoolId, { logo_data: parsed.dataUrl, logo_url: logoPath(ctx.schoolId) });
    if (!school) return NextResponse.json({ error: 'School not found' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'SCHOOL_LOGO_SET', resource: `School: ${school.name}`, details: 'Uploaded a new school logo.' });
    return NextResponse.json({ success: true, logo_url: school.logo_url });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the logo.' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(id, { anyOf: HIRING_TEAM });
    const school = db.updateSchool(ctx.schoolId, { logo_data: undefined, logo_url: undefined });
    if (!school) return NextResponse.json({ error: 'School not found' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'SCHOOL_LOGO_REMOVED', resource: `School: ${school.name}`, details: 'Removed the school logo.' });
    return NextResponse.json({ success: true, logo_url: null });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not remove the logo.' }, { status: 500 });
  }
}
