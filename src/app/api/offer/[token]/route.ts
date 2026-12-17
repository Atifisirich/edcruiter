import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkRateLimit } from '@/lib/rateLimit';
import { cancelOpenInterviews } from '@/lib/withdrawal';
import {
  acceptOffer,
  declineOffer,
  declineReasonText,
  looksLikeOfferToken,
  offerAnswer,
} from '@/lib/offerResponse';
import { isRealEmail } from '@/lib/offerTemplates';
import type { Candidate } from '@/lib/types';

/**
 * The teacher's private offer link. No sign-in: the token in the link is the
 * secret, made when the offer was marked sent. GET shows only what the teacher
 * should see about their own offer; POST is their answer, once.
 */

const NOT_FOUND = { error: 'This offer link is not valid. Please ask the school for a new one.' };

function find(token: string): Candidate | undefined {
  if (!looksLikeOfferToken(token)) return undefined;
  return db.findCandidateByOfferToken(token);
}

function view(c: Candidate) {
  const school = db.getSchoolById(c.school_id);
  const d = c.offer_letter?.details;
  const answer = offerAnswer(c);
  return {
    name: c.name,
    school_name: d?.school_name || school?.name || '',
    school_logo: school?.logo_url || null,
    role: d?.designation || c.final_offer?.role_name || 'Teacher',
    subject: d?.subject || c.applied_subject || '',
    grades: d?.grade_segment || c.applied_segment || '',
    campus: [d?.branch_name, d?.branch_location].filter(Boolean).join(', '),
    monthly_salary: d?.monthly_salary || (c.final_offer?.monthly ? `₹${c.final_offer.monthly.toLocaleString('en-IN')}` : ''),
    joining_date: d?.joining_date || '',
    offer_sent_at: c.offer_letter_sent_at || null,
    status: answer,
    answered_at: answer === 'accepted' ? c.offer_accepted_at : answer === 'declined' ? c.rejected_by_candidate_at : null,
    reason: answer === 'declined' ? declineReasonText(c) : null,
    // The letter itself, as the school sent it, so the teacher can read and print it.
    letter: c.offer_letter ? { details: c.offer_letter.details, text: c.offer_letter.text ?? null } : null,
    // Where the teacher can write with a question: whoever the emailed letter said replies go to, else the school.
    reply_to: [...(c.offer_sends ?? [])].reverse().find((r) => r.reply_to)?.reply_to
      || (school?.offer_email?.sender === 'school_address' && isRealEmail(school.offer_email.address) ? school.offer_email.address : '')
      || (isRealEmail(school?.primary_contact?.email) ? school!.primary_contact.email : '')
      || null,
    // The school withdrew the offer, or there is no offer to answer.
    closed: !!c.rejected_by_school_at || !c.offer_letter_sent_at || (answer === 'pending' && !!(c.joined_at || c.not_joined_at)),
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const rl = checkRateLimit(req, 'offer-view', { max: 60, windowMs: 10 * 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Please wait a few minutes.' }, { status: 429 });
  const { token } = await params;
  const c = find(token);
  if (!c) return NextResponse.json(NOT_FOUND, { status: 404 });
  return NextResponse.json({ offer: view(c) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const rl = checkRateLimit(req, 'offer-answer', { max: 10, windowMs: 10 * 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Please wait a few minutes.' }, { status: 429 });
  const { token } = await params;
  const c = find(token);
  if (!c) return NextResponse.json(NOT_FOUND, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== 'accept' && action !== 'decline') return NextResponse.json({ error: 'Choose accept or decline.' }, { status: 400 });

  const nowIso = new Date().toISOString();
  const result = action === 'accept'
    ? acceptOffer(c, 'link', nowIso)
    : declineOffer(c, { reason_key: body.reason_key, reason: body.reason }, 'link', nowIso);
  if (!result.ok) return NextResponse.json({ error: result.error, offer: view(c) }, { status: 409 });

  const saved = db.updateCandidate(c.school_id, c.id, result.updates);
  if (!saved) return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 500 });

  const said = action === 'accept' ? 'accepted the offer' : `declined the offer (${declineReasonText(saved)})`;
  db.addAuditLog({
    id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    school_id: c.school_id,
    actor_id: `candidate:${c.id}`,
    actor_name: 'the teacher',
    // Audit entries need a staff role; the name above says it was the teacher.
    actor_role: 'SCHOOL_ADMIN',
    action: action === 'accept' ? 'OFFER_ACCEPTED' : 'OFFER_DECLINED',
    resource: `Candidate: ${c.name}`,
    details: `${c.name} ${said} on their offer link.`,
    timestamp: nowIso,
  });

  // Tell the school admin and HR, in the app.
  const title = action === 'accept' ? `${c.name} accepted the offer` : `${c.name} declined the offer`;
  const body2 = action === 'accept'
    ? `${c.name} accepted the offer on their link.`
    : `${c.name} declined the offer on their link. Reason: ${declineReasonText(saved)}`;
  for (const u of db.getUsersBySchool(c.school_id)) {
    if (u.role !== 'SCHOOL_ADMIN' && u.role !== 'HR') continue;
    db.addNotification({
      id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      school_id: c.school_id,
      user_id: u.id,
      // A teacher's answer is closest to "something came back for you to look at".
      kind: 'offer_answered',
      title,
      body: body2,
      href: `/admin/candidates/${c.id}`,
      created_at: nowIso,
    });
  }

  if (action === 'decline') cancelOpenInterviews(c.school_id, c.id, 'the teacher', 'the teacher declined the offer');

  return NextResponse.json({ success: true, offer: view(saved) });
}
