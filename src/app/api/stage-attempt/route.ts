import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, authErrorResponse, requireCandidate } from '@/lib/auth';
import { findActivePack } from '@/lib/ensurePack';
import { candidateTestStatus, notifyMissingTest } from '@/lib/testGate';
import { beginAttempt } from '@/lib/attemptService';
import { ATTEMPT_STAGES, canStart, routeOf } from '@/lib/stageAttempts';
import type { AssessmentPack, StageKey } from '@/lib/types';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { needsAccount } from '@/lib/teacherAccounts/accountGate';

/**
 * Opens one stage for the signed-in candidate. Their questions are only sent now,
 * not when the page loads, and only for the stage they are about to take. A stage
 * left half way and opened again later gets new questions (see stageAttempts.ts).
 */
export async function POST(req: NextRequest) {
  try {
    const session = await requireCandidate();
    assertSchoolActive(session.schoolId);
    const body = await req.json().catch(() => ({}));
    const stage = String(body.stage_key || '') as StageKey;
    if (!(ATTEMPT_STAGES as string[]).includes(stage)) {
      return NextResponse.json({ error: 'That stage cannot be started this way.' }, { status: 400 });
    }

    const candidate = db.getCandidateById(session.schoolId, session.candidateId);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

    const done = db.getStageResultsByCandidate(candidate.school_id, candidate.id).map((r) => r.stage_key);
    if (done.includes(stage)) {
      return NextResponse.json({ error: 'You have already finished this stage.', code: 'already_done' }, { status: 409 });
    }
    if (!canStart(stage, done, routeOf(candidate))) {
      return NextResponse.json({ error: 'Please finish the earlier stages first.', code: 'earlier_stage_open' }, { status: 409 });
    }

    // A teacher who has not begun must have signed in or made their Edcruiter account first.
    // Fails open when accounts are switched off or cannot be read, so an outage never blocks a test.
    try {
      const teachers = getTeacherStore();
      if (teachers) {
        const started = done.length + db.getStageAttempts(candidate.school_id, candidate.id).length;
        const linked = (await teachers.linkedCandidateIds(candidate.school_id, [candidate.id])).includes(candidate.id);
        if (needsAccount(candidate, linked, started)) {
          return NextResponse.json({ error: 'Please create your Edcruiter account first, then start your test.', code: 'account_required' }, { status: 403 });
        }
      }
    } catch { /* fail open */ }

    // The school policy step uses nothing from the subject test, so it never waits for one to be prepared.
    const policyOnly = stage === 'hr_policy_briefing';
    if (!policyOnly) {
      const status = candidateTestStatus(candidate);
      if (status.state === 'needs_subject') {
        return NextResponse.json({ error: 'Please choose the subject you teach first.', code: 'needs_subject' }, { status: 409 });
      }
      if (status.state === 'missing') {
        notifyMissingTest(candidate.school_id, status.subject, status.segment, candidate.name);
        return NextResponse.json({ error: 'Your school is confirming your test. Please check back soon.', code: 'no_test' }, { status: 409 });
      }
    }
    const pack = (policyOnly ? null : findActivePack(candidate.school_id, candidate.applied_subject, candidate.applied_segment)) ?? ({} as AssessmentPack);

    const began = await beginAttempt(candidate, pack, stage);
    if (!began.ok) {
      return NextResponse.json({
        error: `You have used all ${began.allowed} goes at this stage. The school has been told and can allow another.`,
        code: 'no_goes_left',
      }, { status: 403 });
    }

    return NextResponse.json({
      attempt: { id: began.attempt.id, number: began.attempt.number, resumed: began.resumed, allowed: began.allowed },
      content: began.content,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not start this stage.' }, { status: 500 });
  }
}
