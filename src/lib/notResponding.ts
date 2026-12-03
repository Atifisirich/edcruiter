/**
 * "Not responding": candidates HR (or the admin) set aside because they never
 * answer: no reply, no pick-up, never started the test. They leave the main
 * list, its tabs and counts, and the dashboard, and nothing automatic (AI
 * calls, retries, the test link sent after a wait) goes to them. Nothing is
 * deleted: they can be opened, and moved back in one click. Pure, so the rules
 * are tested without a page or a server.
 */

import type { Candidate, NotResponding, NotRespondingRule, ScreeningCall } from './types';
import { candidateState } from './candidateProgress';
import { daysSince } from './dates';

export const MAX_SET_ASIDE_PER_REQUEST = 500;

export function isNotResponding(c: Pick<Candidate, 'not_responding'> | null | undefined): boolean {
  return !!c?.not_responding;
}

/** Why this candidate cannot be set aside, or null when they can. */
export function setAsideProblem(c: Pick<Candidate, 'not_responding' | 'status' | 'selected_at' | 'lead'>): string | null {
  if (c.lead && c.lead.status !== 'moved') return 'They are on a lead list. Manage them there.';
  if (c.status === 'hired' || c.selected_at) return 'They are already selected.';
  if (isNotResponding(c)) return 'Already in Not responding.';
  return null;
}

/** The change that moves a candidate to Not responding, recording who did it and when. */
export function setAside(actor: { id: string; name: string }, nowIso: string = new Date().toISOString()): { not_responding: NotResponding } {
  return { not_responding: { at: nowIso, by_id: actor.id, by_name: actor.name } };
}

/** The change that moves them back to the main list. */
export function moveBack(): { not_responding: null } {
  return { not_responding: null };
}

/** How the school could still reach them, for the Not responding list. */
export interface Reach {
  phone: boolean;
  whatsapp: boolean;
  email: boolean;
}

const realEmail = (e: string | undefined) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !e.endsWith('.local');
const realPhone = (p: string | undefined) => (p ?? '').replace(/\D/g, '').length >= 10;

export function reachOf(c: Pick<Candidate, 'phone' | 'email'>, whatsappConsent: boolean): Reach {
  const phone = realPhone(c.phone);
  return { phone, whatsapp: phone && whatsappConsent, email: realEmail(c.email) };
}

/** "Phone · WhatsApp · Email", "Phone only", or "No way to reach them". */
export function reachText(r: Reach): string {
  const ways = [r.phone && 'Phone', r.whatsapp && 'WhatsApp', r.email && 'Email'].filter(Boolean) as string[];
  if (!ways.length) return 'No way to reach them';
  if (ways.length === 1) return `${ways[0]} only`;
  return ways.join(' · ');
}

// ---------------------------------------------------------------------------
// Suggestions. A school can turn on a rule that SUGGESTS people for "Not
// responding". Nothing moves on its own: HR sees the list with the reasons and
// confirms each one (the move is the set-aside above).
// ---------------------------------------------------------------------------

export const DEFAULT_NOT_RESPONDING_RULE: NotRespondingRule = { enabled: false, days_without_start: 5, missed_calls: 3 };
export const MAX_RULE_DAYS = 90;
export const MAX_RULE_CALLS = 10;

const wholeIn = (v: unknown, max: number, fallback: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : fallback;
};

/** The school's rule with defaults filled in, from whatever is saved (or sent). */
export function ruleOf(input: unknown): NotRespondingRule {
  const r = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof NotRespondingRule, unknown>>;
  return {
    enabled: r.enabled === true,
    days_without_start: wholeIn(r.days_without_start, MAX_RULE_DAYS, DEFAULT_NOT_RESPONDING_RULE.days_without_start),
    missed_calls: wholeIn(r.missed_calls, MAX_RULE_CALLS, DEFAULT_NOT_RESPONDING_RULE.missed_calls),
  };
}

type CallLike = Pick<ScreeningCall, 'candidate_id' | 'status' | 'started_at'> & { ended_at?: string };

/**
 * How many of the candidate's most recent calls in a row went unanswered (no
 * answer or busy). An answered call ends the run. Calls still planned or
 * ringing, skipped calls and calls that failed on our side are not counted
 * either way: they say nothing about the candidate.
 */
export function missedCallsInARow(calls: CallLike[]): number {
  const done = calls
    .filter((c) => c.status === 'completed' || c.status === 'no_answer' || c.status === 'busy')
    .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''));
  let n = 0;
  for (const c of done) {
    if (c.status === 'completed') break;
    n++;
  }
  return n;
}

/** What the suggestion needs to know about a candidate: the record plus how far through the test they are. */
export type SuggestCandidate = Pick<
  Candidate,
  | 'id' | 'name' | 'created_at' | 'lead' | 'not_responding' | 'whatsapp_invite_sent_at'
  | 'status' | 'shortlist_status' | 'current_stage_key' | 'selected_at' | 'rejected_by_school_at' | 'rejected_by_candidate_at'
> & {
  stages_completed?: number;
  done_keys?: string[];
  interview_mode?: Candidate['interview_mode'];
  ai_interview_status?: string;
};

export interface NotRespondingSuggestion {
  candidate_id: string;
  name: string;
  reasons: string[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * People who look unresponsive under the school's rule, each with the reasons
 * in plain words. Only people still in progress are considered: not leads, not
 * people already set aside, selected, shortlisted, not moving forward, or done
 * with the test. Suggests only; moving them is HR's choice.
 */
export function suggestNotResponding(
  candidates: SuggestCandidate[],
  calls: CallLike[],
  rule: NotRespondingRule | null | undefined,
  now: Date = new Date(),
): NotRespondingSuggestion[] {
  const r = ruleOf(rule);
  if (!r.enabled || (r.days_without_start <= 0 && r.missed_calls <= 0)) return [];

  const callsOf = new Map<string, CallLike[]>();
  for (const call of calls) {
    const list = callsOf.get(call.candidate_id);
    if (list) list.push(call); else callsOf.set(call.candidate_id, [call]);
  }

  const out: NotRespondingSuggestion[] = [];
  for (const c of candidates) {
    if (c.lead && c.lead.status !== 'moved') continue;
    if (isNotResponding(c)) continue;
    const state = candidateState(c);
    if (state.tab !== 'in_progress') continue;

    const theirCalls = callsOf.get(c.id) ?? [];
    const reasons: string[] = [];

    if (r.days_without_start > 0) {
      const started = state.stagesDone > 0 || c.ai_interview_status === 'in_progress' || c.ai_interview_status === 'completed';
      const invitedAt = c.whatsapp_invite_sent_at || c.created_at;
      const days = daysSince(invitedAt, now);
      // An answered call since the invite means they are talking to the school.
      const answeredSince = theirCalls.some((call) => call.status === 'completed' && (call.started_at || '') >= (invitedAt || ''));
      if (!started && !answeredSince && days !== null && days >= r.days_without_start) {
        reasons.push(`${c.whatsapp_invite_sent_at ? 'Invited' : 'Registered'} ${plural(days, 'day', 'days')} ago, never started`);
      }
    }

    if (r.missed_calls > 0) {
      const missed = missedCallsInARow(theirCalls);
      if (missed >= r.missed_calls) reasons.push(`${plural(missed, 'call', 'calls')} in a row not answered`);
    }

    if (reasons.length) out.push({ candidate_id: c.id, name: c.name, reasons });
  }
  return out.sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name));
}
