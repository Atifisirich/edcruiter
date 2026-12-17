import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { applyConsent, applyTick, itemsOf, modeOf } from '@/lib/backgroundCheck';

/** GET ?school_id=…  The checklist and the school's setting. Any staff who can see the school. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { managementView: true });
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    const bc = candidate.background_check;
    return NextResponse.json({
      mode: modeOf(db.getSchoolById(ctx.schoolId)),
      items: itemsOf(bc),
      consent_at: bc?.consent_at ?? null,
      consent_mode: bc?.consent_mode ?? null,
      completed_at: bc?.completed_at ?? null,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the background check.' }, { status: 500 });
  }
}

/**
 * POST ?school_id=…  { key, done, note? }  ticks or un-ticks one item;
 *      { consent_at, consent_mode? }       records the teacher's consent date.
 * HR and the school admin only. Every change is written to the audit log.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const body = await req.json().catch(() => ({}));
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    const now = new Date().toISOString();
    const by = { id: ctx.user.id, name: ctx.user.name };

    let result;
    let action: string;
    let details: string;
    if ('consent_at' in body) {
      result = applyConsent(candidate.background_check, { consent_at: body.consent_at, mode: typeof body.consent_mode === 'string' ? body.consent_mode : undefined }, now);
      action = 'BACKGROUND_CONSENT';
      details = body.consent_at ? `Recorded consent for background verification on ${String(body.consent_at).slice(0, 10)}${body.consent_mode ? ` (${String(body.consent_mode).slice(0, 20)})` : ''}.` : 'Cleared the recorded consent date.';
    } else {
      result = applyTick(candidate.background_check, { key: String(body.key || ''), done: body.done === true, note: typeof body.note === 'string' ? body.note : undefined }, by, now);
      action = body.done === true ? 'BACKGROUND_ITEM_TICKED' : 'BACKGROUND_ITEM_UNTICKED';
      details = `${body.done === true ? 'Ticked' : 'Un-ticked'} "${String(body.key)}"${typeof body.note === 'string' && body.note.trim() ? `. Note: ${body.note.trim().slice(0, 300)}` : ''}.`;
    }
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

    const saved = db.updateCandidate(ctx.schoolId, id, { background_check: result.value });
    if (!saved) return NextResponse.json({ error: 'Could not save.' }, { status: 500 });
    auditAsStaff(ctx, ctx.schoolId, { action, resource: `Candidate: ${candidate.name}`, details });
    return NextResponse.json({
      mode: modeOf(db.getSchoolById(ctx.schoolId)),
      items: itemsOf(result.value),
      consent_at: result.value.consent_at ?? null,
      consent_mode: result.value.consent_mode ?? null,
      completed_at: result.value.completed_at ?? null,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the background check.' }, { status: 500 });
  }
}
