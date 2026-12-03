import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { createTemplate, listTemplates, templateNameFrom } from '@/lib/whatsappTemplates';

/** GET ?school_id=…&fresh=1  The templates Meta has for this school's number. */
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const ctx = await requireSchoolAccess(q.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const school = db.getSchoolById(ctx.schoolId)!;
    const res = await listTemplates(school, { fresh: q.get('fresh') === '1' });
    if (!res.ok) return NextResponse.json({ templates: [], error: res.error, can_create: false });
    return NextResponse.json({ templates: res.templates, can_create: school.whatsapp_hiring?.provider === 'school_waba' || ctx.isSuperAdmin });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the templates.' }, { status: 500 });
  }
}

/**
 * POST { school_id, label, category, language, body, footer?, examples[] }
 * Sends new wording to Meta for approval. On Edcruiter's shared number the
 * templates are shared by every school, so only Edcruiter adds them there.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId)!;
    if (school.whatsapp_hiring?.provider !== 'school_waba' && !ctx.isSuperAdmin) {
      return NextResponse.json({ error: 'Your school sends from Edcruiter\'s shared number, whose templates are shared by every school. Connect your own number to add templates, or ask Edcruiter to add one.' }, { status: 403 });
    }
    const name = templateNameFrom(String(body.label || ''));
    const result = await createTemplate(school, {
      name,
      category: body.category === 'MARKETING' ? 'MARKETING' : 'UTILITY',
      language: String(body.language || 'en'),
      body: String(body.body || ''),
      footer: body.footer ? String(body.footer) : undefined,
      examples: Array.isArray(body.examples) ? body.examples.map((x: unknown) => String(x ?? '')) : [],
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, { action: 'WHATSAPP_TEMPLATE_SUBMITTED', resource: `Template: ${name}`, details: `Sent to Meta for approval (${result.status}).` });
    return NextResponse.json({ ok: true, name, status: result.status });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send the template to Meta.' }, { status: 500 });
  }
}
