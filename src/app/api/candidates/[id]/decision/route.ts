import { backgroundGate } from '@/lib/backgroundCheck';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { decide, mayTake, type DecisionAction, type DecisionInput } from '@/lib/hiringDecision';
import { notifyCandidateDeclined } from '@/lib/candidateOutcome';
import { checkRateLimit } from '@/lib/rateLimit';
import { canDecideRound, roundsFor } from '@/lib/reviewRounds';
import { reviewStillOwed } from '@/lib/roundReview';
import { matchRole } from '@/lib/payGuide';
import { buildSentLetter } from '@/lib/offerTemplates';
import { parseSendChoices, sendLine } from '@/lib/offerSending';
import { deliverOffer } from '@/lib/offerDelivery';
import { notifyPassedTo } from '@/lib/reviewNotify';
import { cancelOpenInterviews } from '@/lib/withdrawal';
import { isAdmin } from '@/lib/permissions';
import type { ReviewRound, RoundAssignment } from '@/lib/types';
import { ATTEMPT_STAGES } from '@/lib/stageAttempts';
import { ensureOnboardingStarted } from '@/lib/onboarding';
import type { StageKey } from '@/lib/types';
import { stepsOf } from '@/lib/candidateProgress';

const ACTIONS = new Set<DecisionAction>(['shortlist', 'hold', 'reject', 'talent_pool', 'remove_from_pool', 'reopen', 'round_pass', 'round_reject', 'offer_sent', 'candidate_declined', 'offer_accepted', 'joined', 'not_joined', 'undo_joined', 'offer_link']);

function refusal(action: unknown, roundName?: string): string {
  if (action === 'reopen') return 'Only the school admin can reopen a decision.';
  if (action === 'undo_joined') return 'Only the school admin can undo joined or not joined.';
  if (action === 'round_pass' || action === 'round_reject') {
    return roundName
      ? 'Only HR or the school admin can pass a teacher to the next round or stop them. Reviewers give their rating and opinion on the report, and HR decides.'
      : 'Choose an interview round.';
  }
  return 'Only HR or the school admin can do this.';
}

/** Where links in an offer email point: the site's own address when set, else the address this request came to. */
function offerOrigin(req: NextRequest): string {
  return process.env.AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
}

/**
 * A school's decision about a candidate after reading the report: shortlist,
 * hold, not moving forward, an interview round passed or stopped, the offer
 * sent. The rules live in hiringDecision.ts. Who decided comes from the signed-in
 * session, never from the request, and a candidate who is turned down is told
 * once, kindly, without the school's reason.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const found = db.getCandidateByIdPublic(id);
    if (!found) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

    const ctx = await requireSchoolAccess(found.school_id);
    assertSchoolActive(ctx.schoolId);

    const rl = checkRateLimit(req, 'hiring-decision', { max: 120, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many decisions this hour. Try again shortly.' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const rounds = roundsFor(db.getSchoolById(ctx.schoolId), db.getCandidateById(ctx.schoolId, id));
    const round = rounds.find((r) => r.id === body.round);
    const me = { role: ctx.role, role_id: ctx.user.role_id };
    // Saving a copy of a letter, or sending it again, needs the same permission as sending one.
    if (!mayTake(body.action === 'offer_record' || body.action === 'offer_send' ? 'offer_sent' : body.action, me, round)) {
      return NextResponse.json({ error: refusal(body.action, round?.name) }, { status: 403 });
    }

    // Not a decision about the candidate: the school lets them have one more go at a stage
    // after they have used the goes they are given.
    if (body.action === 'allow_retry') {
      const stage = String(body.stage_key || '') as StageKey;
      if (!(ATTEMPT_STAGES as string[]).includes(stage)) return NextResponse.json({ error: 'Choose a stage.' }, { status: 400 });
      const target = db.getCandidateById(ctx.schoolId, id);
      if (!target) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
      const extra = { ...(target.extra_attempts || {}), [stage]: (target.extra_attempts?.[stage] ?? 0) + 1 };
      const saved = db.updateCandidate(ctx.schoolId, id, { extra_attempts: extra });
      auditAsStaff(ctx, ctx.schoolId, {
        action: 'DECISION_ALLOW_RETRY',
        resource: `Candidate: ${target.name}`,
        details: `Allowed one more go at ${stage.replace(/_/g, ' ')}.`,
      });
      return NextResponse.json({ success: true, message: 'One more go allowed. The candidate gets a new set of questions.', candidate: saved });
    }

    // An offer marked sent before copies were kept: HR enters what the letter said, and it is kept
    // for viewing, dated to the day it was sent. The decision itself does not change.
    if (body.action === 'offer_record') {
      const target = db.getCandidateById(ctx.schoolId, id);
      if (!target) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
      if (!target.offer_letter_sent_at) return NextResponse.json({ error: 'No offer has been marked sent for this teacher yet.' }, { status: 400 });
      if (target.offer_letter) return NextResponse.json({ error: 'A copy of this offer letter is already saved.' }, { status: 409 });
      const built = buildSentLetter(body.letter, target, db.getSchoolById(ctx.schoolId) ?? null, ctx.user.name, new Date(target.offer_letter_sent_at));
      if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 });
      const saved = db.updateCandidate(ctx.schoolId, id, { offer_letter: built.letter });
      if (!saved) return NextResponse.json({ error: 'Could not save the copy.' }, { status: 500 });
      auditAsStaff(ctx, ctx.schoolId, {
        action: 'DECISION_OFFER_RECORD',
        resource: `Candidate: ${target.name}`,
        details: `Saved a copy of the offer letter sent earlier: ${built.letter.details.monthly_salary} a month, joining ${built.letter.details.joining_date}.`,
      });
      return NextResponse.json({ success: true, message: 'Copy saved.', candidate: saved });
    }

    // The offer already went out: send it again (say by email from here), or record another way it went.
    if (body.action === 'offer_send') {
      const target = db.getCandidateById(ctx.schoolId, id);
      const school = db.getSchoolById(ctx.schoolId);
      if (!target || !school) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
      if (!target.offer_letter_sent_at) return NextResponse.json({ error: 'Mark the offer as sent first.' }, { status: 400 });
      const choices = parseSendChoices(body.sending, target);
      if (!choices.ok) return NextResponse.json({ error: choices.error }, { status: 400 });
      const delivered = await deliverOffer({ school, letter: target.offer_letter, token: target.offer_token, choices: choices.choices, actor: ctx.user, origin: offerOrigin(req) });
      if (!delivered.ok) return NextResponse.json({ error: delivered.error }, { status: 400 });
      const saved = db.updateCandidate(ctx.schoolId, id, { offer_sends: [...(target.offer_sends ?? []), ...delivered.records] });
      if (!saved) return NextResponse.json({ error: 'Could not save how it was sent.' }, { status: 500 });
      auditAsStaff(ctx, ctx.schoolId, { action: 'DECISION_OFFER_SEND', resource: `Candidate: ${target.name}`, details: delivered.records.map(sendLine).join('. ') + '.' });
      const emailed = delivered.records.some((r) => r.channel === 'app_email');
      return NextResponse.json({ success: true, message: `${emailed ? 'Offer letter emailed.' : 'Saved.'}${delivered.note ? ` ${delivered.note}` : ''}`, candidate: saved });
    }

    if (!ACTIONS.has(body.action)) return NextResponse.json({ error: 'That action is not recognised.' }, { status: 400 });
    const input: DecisionInput = {
      action: body.action,
      round: round?.id,
      note: typeof body.note === 'string' ? body.note.slice(0, 1000) : undefined,
      date: typeof body.date === 'string' ? body.date.slice(0, 10) : undefined,
      reasonKey: typeof body.reason_key === 'string' && body.reason_key ? body.reason_key : undefined,
      availableFrom: typeof body.available_from === 'string' ? body.available_from.slice(0, 10) : undefined,
    };

    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

    // Shortlisting before the test is finished needs a reason: how many steps are done comes from the saved results.
    if (input.action === 'shortlist') {
      const keys = [...new Set(db.getStageResultsByCandidate(ctx.schoolId, id).map((r) => r.stage_key))];
      input.steps = stepsOf({ ...candidate, stages_completed: keys.length, done_keys: keys, ai_interview_status: candidate.ai_interview?.status });
    }

    // A reviewer was given this teacher: HR waits for their report card before passing or stopping.
    if ((input.action === 'round_pass' || input.action === 'round_reject') && round && reviewStillOwed(candidate, round.id) && !isAdmin(ctx.role)) {
      return NextResponse.json({ error: `Wait for ${candidate.round_assignments?.[round.id]?.user_name ?? 'the reviewer'} to give their review of the ${round.name} round first.` }, { status: 409 });
    }

    // At the final round, when the Pay Guide covers this teacher, the offer must be set and approved first.
    if (input.action === 'round_pass' && round && rounds[rounds.length - 1]?.id === round.id) {
      const payRole = matchRole(db.getSchoolById(ctx.schoolId)?.pay_guide, candidate);
      if (payRole) {
        const o = candidate.final_offer;
        const wait = !o ? 'The decision-maker has not set the salary offer yet.'
          : o.status === 'pending_approval' ? 'The offer is waiting for the school admin to approve it, because it is outside the Pay Guide.'
          : o.status === 'refused' ? 'The school admin did not approve that offer. The decision-maker needs to make a new one.'
          : '';
        if (wait) return NextResponse.json({ error: `${wait} Then you can select this teacher.` }, { status: 409 });
      }
    }

    const outcome = decide(candidate, input, { id: ctx.user.id, name: ctx.user.name }, undefined, rounds);
    if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: 400 });

    // Background verification: the school can require it before the offer goes out or before joining.
    if (input.action === 'offer_sent' || input.action === 'joined') {
      const blocked = backgroundGate(db.getSchoolById(ctx.schoolId), candidate, input.action === 'joined' ? 'joined' : 'offer');
      if (blocked) return NextResponse.json({ error: blocked }, { status: 400 });
    }

    // The offer letter that went with "offer sent", when it was prepared here, is kept so it can be printed again.
    // ("Offer already sent" sends no letter.)
    let letterNote = '';
    if (input.action === 'offer_sent' && body.letter) {
      const built = buildSentLetter(body.letter, candidate, db.getSchoolById(ctx.schoolId) ?? null, ctx.user.name);
      if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 });
      (outcome.updates as Record<string, unknown>).offer_letter = built.letter;
      letterNote = ` Letter: ${built.letter.template_name}, ${built.letter.details.monthly_salary} a month, joining ${built.letter.details.joining_date}.`;
    }

    // How the offer went to the teacher. "Email it from Edcruiter" sends it now, before anything is saved,
    // so an offer is never recorded as emailed when the email did not go.
    let sendNote = '';
    if (input.action === 'offer_sent' && body.sending !== undefined) {
      const u = outcome.updates as Record<string, unknown>;
      const choices = parseSendChoices(body.sending, candidate);
      if (!choices.ok) return NextResponse.json({ error: choices.error }, { status: 400 });
      const school = db.getSchoolById(ctx.schoolId);
      if (!school) return NextResponse.json({ error: 'School not found' }, { status: 404 });
      const delivered = await deliverOffer({
        school,
        letter: (u.offer_letter as typeof candidate.offer_letter) ?? candidate.offer_letter,
        token: u.offer_token as string,
        choices: choices.choices,
        actor: ctx.user,
        origin: offerOrigin(req),
      });
      if (!delivered.ok) return NextResponse.json({ error: delivered.error }, { status: 400 });
      u.offer_sends = [...(candidate.offer_sends ?? []), ...delivered.records];
      letterNote += ` ${delivered.records.map(sendLine).join('. ')}.`;
      if (delivered.records.some((r) => r.channel === 'app_email')) outcome.message = 'Offer letter emailed to the teacher and marked as sent.';
      if (delivered.note) sendNote = ` ${delivered.note}`;
    }

    // A teacher marked joined starts the school's onboarding checklist straight away, when the school has one.
    if (input.action === 'joined') {
      const u = outcome.updates as Record<string, unknown>;
      const onboarding = ensureOnboardingStarted({ ...candidate, joined_at: u.joined_at as string }, db.getSchoolById(ctx.schoolId));
      if (onboarding) u.onboarding = onboarding;
    }

    const updated = db.updateCandidate(ctx.schoolId, id, outcome.updates);
    if (!updated) return NextResponse.json({ error: 'Could not save the decision.' }, { status: 500 });

    auditAsStaff(ctx, ctx.schoolId, {
      action: `DECISION_${input.action.toUpperCase()}`,
      resource: `Candidate: ${candidate.name}`,
      details: `${outcome.message}${letterNote}${input.availableFrom && input.action === 'talent_pool' ? ` Available from ${input.availableFrom}.` : ''}${input.reasonKey && input.action !== 'candidate_declined' ? ` Reason: ${input.reasonKey}.` : ''}${input.note ? ` Note: ${input.note.trim()}` : ''}`,
    });

    // A teacher who withdrew, or is not moving forward, no longer needs their booked interviews.
    if (input.action === 'candidate_declined' || input.action === 'reject') {
      const closedBy = input.action === 'candidate_declined' ? 'the teacher withdrew' : 'the teacher is not moving forward';
      const n = cancelOpenInterviews(ctx.schoolId, id, ctx.user.name, closedBy);
      if (n) auditAsStaff(ctx, ctx.schoolId, { action: 'INTERVIEW_CANCELLED', resource: `Candidate: ${candidate.name}`, details: `${n} booked interview${n === 1 ? '' : 's'} cancelled because ${closedBy}.` });
    }

    // A yes moves the teacher on: whoever runs the next round (and HR) is told to book it.
    let nextUp: ReviewRound | null | undefined;
    let toldNext: string[] = [];
    const passedRound = rounds.find((r) => r.id === round?.id);
    if ((input.action === 'round_pass' || input.action === 'round_reject') && passedRound) {
      // The round is decided, so its booked slot is no longer open.
      for (const iv of db.getScheduledInterviewsByCandidate(ctx.schoolId, id)) {
        if (iv.round === passedRound.id && iv.status === 'scheduled') db.updateScheduledInterview(iv.id, { status: 'completed' });
      }
    }
    if (input.action === 'round_pass' && passedRound) {
      const at = rounds.findIndex((r) => r.id === passedRound.id);
      nextUp = rounds[at + 1] ?? null;
      // HR passes the teacher on and, in the same step, can hand them to the next round's reviewer.
      if (nextUp && typeof body.next_user_id === 'string' && body.next_user_id) {
        const next = db.getUsersBySchool(ctx.schoolId).find((u) => u.id === body.next_user_id);
        if (next && next.role !== 'HR' && canDecideRound(next, nextUp)) {
          const assignment: RoundAssignment = { user_id: next.id, user_name: next.name, assigned_at: new Date().toISOString(), assigned_by_name: ctx.user.name };
          const fresh = db.getCandidateById(ctx.schoolId, id);
          db.updateCandidate(ctx.schoolId, id, { round_assignments: { ...(fresh?.round_assignments ?? {}), [nextUp.id]: assignment } });
          notifyPassedTo({ schoolId: ctx.schoolId, reviewer: next, candidate, round: nextUp, byName: ctx.user.name });
          toldNext = [next.name];
        }
      }
    }

    const candidateNotified = outcome.declinesCandidate && body.notify_candidate !== false
      ? await notifyCandidateDeclined(ctx.schoolId, id).catch(() => undefined)
      : undefined;

    return NextResponse.json({
      success: true,
      message: `${outcome.message}${sendNote}`,
      candidate: db.getCandidateById(ctx.schoolId, id) || updated,
      candidate_notified: candidateNotified,
      ...(nextUp !== undefined ? { next_round: nextUp, next_round_told: toldNext } : {}),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the decision.' }, { status: 500 });
  }
}
