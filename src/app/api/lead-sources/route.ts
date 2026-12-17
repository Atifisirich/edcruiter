import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { SOURCE_KINDS, applyLink, sourceStats } from '@/lib/leadSources';
import { addSource, archiveSource, getIntake, getMeta, listSources } from '@/lib/leadSourceStore';

/**
 * Lead sources for a school.
 *   GET    ?school_id=…              sources with their apply links, numbers per source, the Meta and webhook setup
 *   POST   { school_id, name, kind } a new tracked source
 *   DELETE ?school_id=…&id=…         stop offering a source (its link keeps tagging applicants)
 */
function origin(req: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const base = origin(req);
    const sources = listSources(ctx.schoolId).map((s) => ({ ...s, link: applyLink(base, s.token) }));
    const stats = sourceStats(db.getCandidatesBySchool(ctx.schoolId, { leads: 'include', notResponding: 'include' }));
    const vacancies = db.getJobsBySchool(ctx.schoolId).filter((j) => j.status !== 'closed').map((j) => ({ id: j.id, title: j.title }));
    const meta = getMeta(ctx.schoolId) ?? null;
    const intake = getIntake(ctx.schoolId) ?? null;
    return NextResponse.json({
      kinds: SOURCE_KINDS.map((k) => ({ key: k.key, label: k.label })),
      sources,
      stats,
      vacancies,
      meta,
      intake: intake ? { secret: intake.secret } : null,
      urls: { meta: `${base}/api/webhooks/meta-leads`, intake: `${base}/api/webhooks/lead-intake`, go: `${base}/api/lead-sources/go` },
      meta_ready: Boolean(process.env.META_LEADS_VERIFY_TOKEN && process.env.META_APP_SECRET),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the lead sources.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);
    const result = addSource(ctx.schoolId, String(body.name ?? ''), String(body.kind ?? 'other'));
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'LEAD_SOURCE_CREATED', resource: `Lead source: ${result.name}`, details: 'Created a tracked apply link.' });
    return NextResponse.json({ source: { ...result, link: applyLink(origin(req), result.token) } }, { status: 201 });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not create the source.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sp = new URL(req.url).searchParams;
    const ctx = await requireSchoolAccess(sp.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    if (!archiveSource(ctx.schoolId, sp.get('id') ?? '')) return NextResponse.json({ error: 'Source not found.' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not remove the source.' }, { status: 500 });
  }
}
