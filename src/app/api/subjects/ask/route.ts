import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { isUnresolvedSubject } from '@/lib/subjectCatalog';
import { sendAssessmentInvite, sendInviteEmail } from '@/lib/assessmentInvite';

const ASK_AGAIN_AFTER_MS = 24 * 60 * 60_000;
const MAX_PER_CALL = 200;

/**
 * POST ?school_id=…  { ids?: string[] }
 * Asks teachers with no subject to choose one: they get their personal link (WhatsApp
 * if they agreed, and email), and it opens the subject picker. Without ids, everyone
 * who has no subject is asked. Nobody is asked twice within a day. Each is marked
 * needs_subject so HR can filter for them.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const wanted = Array.isArray(body.ids) ? new Set<string>(body.ids.map(String)) : null;
    const open = db.getCandidatesBySchool(ctx.schoolId).filter((c) => isUnresolvedSubject(c.applied_subject) && (!wanted || wanted.has(c.id)));

    const now = Date.now();
    let asked = 0, whatsapp = 0, email = 0, recently = 0, unreachable = 0;
    for (const c of open.slice(0, MAX_PER_CALL)) {
      if (c.subject_asked_at && now - Date.parse(c.subject_asked_at) < ASK_AGAIN_AFTER_MS) { recently++; continue; }
      let reached = false;
      if (c.phone) {
        const r = await sendAssessmentInvite(school, c).catch(() => ({ ok: false } as const));
        if (r.ok) { whatsapp++; reached = true; }
      }
      if (await sendInviteEmail(school, c).catch(() => false)) { email++; reached = true; }
      db.updateCandidate(ctx.schoolId, c.id, { needs_subject: true, ...(reached ? { subject_asked_at: new Date().toISOString() } : {}) });
      if (reached) asked++; else unreachable++;
    }
    auditAsStaff(ctx, ctx.schoolId, { action: 'CANDIDATE_SUBJECT_ASKED', resource: `${asked} candidates`, details: `Asked ${asked} teachers to choose their subject (${whatsapp} by WhatsApp, ${email} by email).` });
    return NextResponse.json({ asked, whatsapp, email, asked_recently: recently, could_not_reach: unreachable, left_for_next_time: Math.max(0, open.length - MAX_PER_CALL) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send the requests.' }, { status: 500 });
  }
}
