/**
 * The decisions a school makes about a candidate after reading the report, and
 * what each one changes. Pure, so the rules are tested without a page or a
 * server. The route that applies them records who decided (from the session,
 * never typed) and tells a declined candidate once.
 *
 *   Review -> Shortlist -> the school's review rounds, in order -> Offer sent
 *               |  or hold, or "not moving forward" at any point
 *
 * The rounds are the school's own (reviewRounds.ts); the last one is the final
 * yes or no. Who may take each action is in mayTake below.
 */

import { isAdmin, isHiringTeam } from './permissions';
import { DEFAULT_ROUNDS, currentRound as nextRound, isSelected } from './reviewRounds';
import { checkAvailableFrom, checkHoldReason, checkRejectReason } from './decisionReasons';
import { acceptOffer, checkDeclineReason, declineUpdates, makeOfferToken } from './offerResponse';
import type { Candidate, InterviewDecision, InterviewRound, ReviewRound, RoundResult, User } from './types';

export type DecisionAction =
  | 'shortlist'
  | 'hold'
  | 'reject'
  | 'talent_pool'
  | 'remove_from_pool'
  | 'reopen'
  | 'round_pass'
  | 'round_reject'
  | 'offer_sent'
  | 'candidate_declined'
  | 'offer_accepted'
  | 'joined'
  | 'not_joined'
  | 'undo_joined'
  | 'offer_link';

/**
 * Who may take an action. HR and the admin run the shortlist, the offer, and
 * passing a teacher from one round to the next (or stopping them). A reviewer
 * never passes or stops anyone: they give their report card (roundReview.ts)
 * and HR decides. Only the admin may undo a decision.
 */
export function mayTake(
  action: DecisionAction | 'allow_retry',
  user: Pick<User, 'role' | 'role_id'>,
  _round?: ReviewRound
): boolean {
  switch (action) {
    case 'reopen':
    case 'undo_joined':
      return isAdmin(user.role);
    case 'round_pass':
    case 'round_reject':
      return isHiringTeam(user.role);
    default:
      return isHiringTeam(user.role);
  }
}

export interface DecisionInput {
  action: DecisionAction;
  round?: InterviewRound;
  note?: string;
  /** The meeting the round was held in, when it was a scheduled interview. */
  meetingLink?: string;
  /** 'joined': the day they joined, YYYY-MM-DD. Today when left out. */
  date?: string;
  /** 'candidate_declined': the reason picked from OFFER_DECLINE_REASONS. */
  reasonKey?: string;
  /** 'talent_pool': the day they are available from, YYYY-MM-DD. */
  availableFrom?: string;
  /**
   * Test steps the candidate has finished and the total (candidateProgress.stepsOf).
   * Shortlisting before they are all done needs a reason. Left out: treated as finished.
   */
  steps?: { done: number; total: number };
}

export type DecisionOutcome =
  | { ok: true; updates: Record<string, unknown>; message: string; declinesCandidate: boolean }
  | { ok: false; error: string };

const MIN_NOTE = 3;

function isClosed(c: Pick<Candidate, 'status' | 'rejected_by_school_at' | 'rejected_by_candidate_at'>): boolean {
  return c.status === 'rejected' || !!c.rejected_by_school_at || !!c.rejected_by_candidate_at;
}

/** Which round a shortlisted candidate is waiting on: the first one not yet cleared. Null when every round is cleared. */
export function currentRound(
  c: Pick<Candidate, 'round_results' | 'rm_clearance' | 'ih_clearance' | 'coo_clearance'>,
  rounds: ReviewRound[] = DEFAULT_ROUNDS
): InterviewRound | null {
  return nextRound(c, rounds)?.id ?? null;
}

export function decide(
  c: Candidate,
  input: DecisionInput,
  actor: { id: string; name: string },
  nowIso: string = new Date().toISOString(),
  rounds: ReviewRound[] = DEFAULT_ROUNDS
): DecisionOutcome {
  const note = (input.note ?? '').trim();
  const closed = isClosed(c);
  const shortlisted = c.shortlist_status === 'shortlisted' || c.status === 'passed';
  const selected = isSelected(c, rounds);

  switch (input.action) {
    case 'shortlist': {
      if (closed) return { ok: false, error: 'This candidate is not moving forward. Reopen them first.' };
      if (c.status === 'hired' || c.selected_at) return { ok: false, error: 'This candidate is already selected.' };
      const updates: Record<string, unknown> = { shortlist_status: 'shortlisted', status: 'passed', hold_reason: null, talent_pool: null };
      const unfinished = input.steps && input.steps.done < input.steps.total;
      if (unfinished) {
        if (note.length < MIN_NOTE) return { ok: false, error: 'Please say why this candidate is shortlisted without finishing the test. Only your school sees it.' };
        updates.shortlisted_direct = { reason: note, at: nowIso, by: { id: actor.id, name: actor.name }, stages_done: input.steps!.done };
      }
      return {
        ok: true,
        updates,
        message: unfinished ? 'Shortlisted by HR – direct. They can now be scheduled for interviews.' : 'Shortlisted. They can now be scheduled for interviews.',
        declinesCandidate: false,
      };
    }

    case 'hold': {
      if (closed) return { ok: false, error: 'This candidate is not moving forward. Reopen them first.' };
      if (shortlisted) return { ok: false, error: 'This candidate is already shortlisted.' };
      const why = checkHoldReason(input.reasonKey, note);
      if (!why.ok) return { ok: false, error: input.reasonKey ? why.error : 'Choose why this candidate is on hold, and add a comment.' };
      return {
        ok: true,
        updates: { shortlist_status: 'hold', hold_reason: { key: why.key, text: why.text, at: nowIso, by: { id: actor.id, name: actor.name } } },
        message: 'Put on hold.',
        declinesCandidate: false,
      };
    }

    case 'talent_pool': {
      if (closed) return { ok: false, error: 'This candidate is not moving forward. Reopen them first.' };
      if (c.status === 'hired' || c.selected_at) return { ok: false, error: 'This candidate is already selected.' };
      if (c.talent_pool) return { ok: false, error: 'This candidate is already in the talent pool.' };
      const when = checkAvailableFrom(input.availableFrom, nowIso);
      if (!when.ok) return { ok: false, error: when.error };
      if (note.length < MIN_NOTE) return { ok: false, error: 'Please write why you are keeping them for later. Only your school sees it.' };
      return {
        ok: true,
        updates: { talent_pool: { available_from: when.date, reason: note, at: nowIso, by: { id: actor.id, name: actor.name } } },
        message: 'Kept in the talent pool. You will be reminded when they are available.',
        declinesCandidate: false,
      };
    }

    case 'remove_from_pool': {
      if (!c.talent_pool) return { ok: false, error: 'This candidate is not in the talent pool.' };
      return { ok: true, updates: { talent_pool: null }, message: 'Back in the active list.', declinesCandidate: false };
    }

    case 'reject': {
      if (c.status === 'hired' || c.selected_at) return { ok: false, error: 'This candidate is already selected.' };
      const why = checkRejectReason(input.reasonKey, note);
      if (!why.ok) return { ok: false, error: input.reasonKey ? why.error : 'Choose a reason for rejecting, and add a note. Only your school sees it.' };
      return {
        ok: true,
        updates: {
          status: 'rejected',
          shortlist_status: 'rejected',
          rejected_by_school_at: nowIso,
          rejected_by_school_reason: why.text,
          reject_reason_key: why.key,
          hold_reason: null,
          talent_pool: null,
        },
        message: 'Rejected.',
        declinesCandidate: true,
      };
    }

    case 'reopen': {
      if (!closed && c.shortlist_status !== 'hold') return { ok: false, error: 'Only a candidate who is on hold or not moving forward can be reopened.' };
      return {
        ok: true,
        updates: {
          status: 'in_progress',
          shortlist_status: 'pending',
          rejected_by_school_at: null,
          rejected_by_school_reason: null,
          reject_reason_key: null,
          hold_reason: null,
          rejected_by_candidate_at: null,
          rejected_by_candidate_reason: null,
          rejected_by_candidate_reason_key: null,
          rejected_by_candidate_via: null,
        },
        message: 'Back under review.',
        declinesCandidate: false,
      };
    }

    case 'round_pass':
    case 'round_reject': {
      if (closed) return { ok: false, error: 'This candidate is not moving forward.' };
      if (!shortlisted) return { ok: false, error: 'Shortlist the candidate before recording an interview.' };
      const index = rounds.findIndex((r) => r.id === input.round);
      if (index < 0) return { ok: false, error: 'Choose an interview round.' };
      const wanted = rounds[index];
      const expected = nextRound(c, rounds);
      if (expected === null) return { ok: false, error: 'Every review round is already cleared.' };
      if (expected.id !== wanted.id) {
        return { ok: false, error: `Record the ${expected.name} round first.` };
      }
      const pass = input.action === 'round_pass';
      if (note.length < MIN_NOTE) {
        return { ok: false, error: pass ? 'Please write your opinion of this teacher. Only your school sees it.' : 'Please write why. Only your school sees it.' };
      }
      const last = index === rounds.length - 1;

      const entry: InterviewDecision = {
        round: wanted.id,
        round_label: wanted.name,
        reviewer_id: actor.id,
        reviewer_name: actor.name,
        decision: pass ? 'accepted' : 'rejected',
        reason: note,
        decided_at: nowIso,
      };
      const result: RoundResult = {
        status: pass ? 'cleared' : 'rejected',
        notes: note,
        reviewer_id: actor.id,
        reviewer_name: actor.name,
        completed_at: nowIso,
        ...(input.meetingLink ? { gmeet_link: input.meetingLink } : {}),
      };

      const updates: Record<string, unknown> = {
        round_results: { ...(c.round_results || {}), [wanted.id]: result },
        interview_decisions: [...(c.interview_decisions || []), entry],
      };
      if (!pass) {
        Object.assign(updates, {
          status: 'rejected',
          shortlist_status: 'rejected',
          rejected_by_school_at: nowIso,
          rejected_by_school_reason: note,
        });
      } else if (last) {
        // The final yes. The teacher counts as selected; "hired" waits for the offer letter.
        updates.selected_at = c.selected_at || nowIso;
      }
      return {
        ok: true,
        updates,
        message: !pass
          ? `Stopped at the ${wanted.name} round.`
          : last
          ? 'Final yes. The teacher is selected. Send the offer letter next.'
          : `${wanted.name} round cleared. Next: ${rounds[index + 1].name}.`,
        declinesCandidate: !pass,
      };
    }

    case 'offer_sent': {
      if (!selected) return { ok: false, error: 'The teacher needs the final yes before the offer is marked sent.' };
      return {
        ok: true,
        // The teacher's private link to answer the offer. Kept if one was made before.
        updates: { offer_letter_sent_at: nowIso, status: 'hired', offer_token: c.offer_token || makeOfferToken() },
        message: 'Offer letter marked as sent.',
        declinesCandidate: false,
      };
    }

    case 'candidate_declined': {
      if (c.rejected_by_candidate_at) return { ok: false, error: 'The teacher has already declined.' };
      if (c.joined_at) return { ok: false, error: 'This teacher has already joined.' };
      const reason = checkDeclineReason(input.reasonKey, note, { allowWordsOnly: true });
      if (!reason.ok) return { ok: false, error: input.reasonKey ? reason.error : 'Please write why the teacher declined.' };
      return {
        ok: true,
        updates: declineUpdates(reason.key, reason.text, 'staff', nowIso),
        message: c.offer_letter_sent_at ? 'Recorded that the teacher declined the offer.' : 'Recorded that the teacher withdrew.',
        declinesCandidate: false,
      };
    }

    case 'offer_link': {
      // Offers marked sent before offer links existed: make the teacher's link now.
      if (!c.offer_letter_sent_at) return { ok: false, error: 'Mark the offer as sent first.' };
      if (c.offer_token) return { ok: false, error: 'This offer already has a link.' };
      return { ok: true, updates: { offer_token: makeOfferToken() }, message: 'Offer link made. Send it to the teacher.', declinesCandidate: false };
    }

    case 'offer_accepted': {
      const r = acceptOffer(c, 'staff', nowIso);
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, updates: r.updates, message: 'Recorded that the teacher accepted the offer.', declinesCandidate: false };
    }

    case 'joined': {
      if (!selected && !c.selected_at && !c.offer_letter_sent_at) return { ok: false, error: 'Only a selected teacher can be marked joined.' };
      if (closed) return { ok: false, error: 'This teacher is not moving forward.' };
      if (c.joined_at) return { ok: false, error: 'This teacher is already marked joined.' };
      const day = (input.date || nowIso.slice(0, 10)).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return { ok: false, error: 'Choose the day they joined.' };
      return {
        ok: true,
        updates: { joined_at: day, joined_marked_by: { id: actor.id, name: actor.name }, not_joined_at: null, not_joined_reason: null },
        message: 'Marked as joined.',
        declinesCandidate: false,
      };
    }

    case 'not_joined': {
      if (!selected && !c.selected_at && !c.offer_letter_sent_at) return { ok: false, error: 'Only a selected teacher can be marked as not joined.' };
      if (c.joined_at) return { ok: false, error: 'This teacher is marked joined. Undo that first.' };
      if (c.not_joined_at) return { ok: false, error: 'This teacher is already marked as not joined.' };
      if (note.length < MIN_NOTE) return { ok: false, error: 'Please write why they did not join.' };
      return {
        ok: true,
        updates: { not_joined_at: nowIso, not_joined_reason: note },
        message: 'Marked as did not join.',
        declinesCandidate: false,
      };
    }

    case 'undo_joined': {
      if (!c.joined_at && !c.not_joined_at) return { ok: false, error: 'Nothing to undo: the teacher is not marked joined or not joined.' };
      return {
        ok: true,
        updates: { joined_at: null, joined_marked_by: null, not_joined_at: null, not_joined_reason: null },
        message: 'Joining status cleared.',
        declinesCandidate: false,
      };
    }

    default:
      return { ok: false, error: 'That action is not recognised.' };
  }
}
