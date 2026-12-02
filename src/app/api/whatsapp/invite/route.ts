import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, auditAsStaff, requireSchoolAccess, assertSchoolActive } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { sendAssessmentInvite } from '@/lib/assessmentInvite';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * Sends the assessment_invite template to a candidate at this school.
 *
 * The previous version sent free-form `type: 'text'` to any phone number and
 * any link supplied in the request body, with no auth and no consent check —
 * an unauthenticated caller could make the school's number message anyone
 * with any link, billed to the school's Meta account. This version:
 *   - requires a signed-in staff session scoped to the school,
 *   - only ever messages a real candidate record at that school,
 *   - only ever links to that candidate's own assessment page,
 *   - and only sends when consent has been recorded.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);

    const rl = checkRateLimit(req, 'whatsapp-invite', { max: 100, windowMs: 60 * 60_000 });
    if (!rl.allowed) {
      return NextResponse.json({ error: 'Invite rate limit reached for this hour. Try again shortly.' }, { status: 429 });
    }

    const candidateId = String(body.candidate_id || '').trim();
    if (!candidateId) {
      return NextResponse.json({ error: 'candidate_id is required.' }, { status: 400 });
    }

    const candidate = db.getCandidateById(ctx.schoolId, candidateId);
    if (!candidate) {
      return NextResponse.json({ error: 'Candidate not found at this school.' }, { status: 404 });
    }
    if (!candidate.phone) {
      return NextResponse.json({ error: 'This candidate has no phone number on file.' }, { status: 400 });
    }

    const school = db.getSchoolById(ctx.schoolId);
    if (!school?.whatsapp_hiring || school.whatsapp_hiring.status === 'not_connected') {
      return NextResponse.json({ error: 'Connect a school WhatsApp number first.' }, { status: 400 });
    }

    const origin = process.env.NEXT_PUBLIC_APP_URL || 'https://edcruiter.ai';
    // The button's sign-in link and the variable order live in sendAssessmentInvite.
    const result = await sendAssessmentInvite(school, candidate);

    auditAsStaff(ctx, ctx.schoolId, {
      action: 'WHATSAPP_INVITE',
      resource: candidate.name,
      details: result.ok
        ? `Invite sent, wamid ${result.waMessageId}.`
        : `Invite not sent: ${result.reason}${result.detail ? ` (${result.detail})` : ''}.`
    });

    if (!result.ok) {
      const status = result.reason === 'no_consent' ? 403 : result.reason === 'rate_limited' ? 429 : 502;
      return NextResponse.json({ success: false, reason: result.reason, error: result.detail || result.reason }, { status });
    }

    return NextResponse.json({
      success: true,
      wa_message_id: result.waMessageId,
      to: candidate.phone,
      assessment_url: `${origin}/candidate/${candidate.id}`
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send WhatsApp invite' }, { status: 500 });
  }
}
