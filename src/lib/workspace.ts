import type { AppNotification, CandidateOwnership, FollowUp, NoteKind, WorkspaceEvent } from './types';
import { accessOf } from './permissions';

/**
 * The candidate workspace: one shared place per candidate where the whole hiring
 * team writes notes, one HR is responsible at a time, and follow-ups are kept.
 *
 *  - Everyone on the hiring side may write a note (admin, HR, reviewers, principal,
 *    management). Nobody may edit or delete one. See CandidateNote.
 *  - Only HR and the school admin own a candidate. Taking an unowned candidate is
 *    instant. Giving one away, or asking to take one over, waits for the other
 *    person's yes. The school admin may assign directly.
 *
 * All the rules live here as plain functions so they can be tested without a server.
 */

export const HANDOVER_HOURS = 48;
export const NOTE_MAX = 2000;
export const HANDOVER_NOTE_MIN = 3;

export const NOTE_KINDS: { id: NoteKind; label: string; hint: string; tone: 'slate' | 'indigo' | 'amber' | 'emerald' | 'rose' }[] = [
  { id: 'call', label: 'Call note', hint: 'What was said on a call or chat', tone: 'indigo' },
  { id: 'callback', label: 'Call back', hint: 'They asked to be called at a time', tone: 'amber' },
  { id: 'availability', label: 'Availability', hint: 'When they are free', tone: 'slate' },
  { id: 'request', label: 'Special request', hint: 'Something they asked for', tone: 'amber' },
  { id: 'objection', label: 'Concern', hint: 'Not ready, not interested, or a worry', tone: 'rose' },
  { id: 'info', label: 'Told them', hint: 'What we told the candidate', tone: 'slate' },
  { id: 'plan', label: 'Plan', hint: 'What we will do next', tone: 'indigo' },
  { id: 'decision', label: 'Decision', hint: 'Something decided, shown at the top', tone: 'emerald' },
  { id: 'discussion', label: 'Discussion', hint: 'A question or opinion for the team', tone: 'slate' },
];

/** `correction` is written by the "Correct this note" button, not picked from the list. */
export const KIND_LABEL: Record<NoteKind, string> = { ...Object.fromEntries(NOTE_KINDS.map((k) => [k.id, k.label])), correction: 'Correction' } as Record<NoteKind, string>;
export const KIND_TONE: Record<NoteKind, 'slate' | 'indigo' | 'amber' | 'emerald' | 'rose'> = { ...Object.fromEntries(NOTE_KINDS.map((k) => [k.id, k.tone])), correction: 'amber' } as Record<NoteKind, 'slate' | 'indigo' | 'amber' | 'emerald' | 'rose'>;

export function isNoteKind(v: unknown): v is NoteKind {
  return typeof v === 'string' && (v === 'correction' || NOTE_KINDS.some((k) => k.id === v));
}

/** Everyone who works on hiring may write in the workspace. */
export function canWriteNotes(role: string | undefined): boolean {
  return accessOf(role) !== null;
}

/** Only HR and the school admin can be responsible for a candidate. */
export function canOwn(role: string | undefined): boolean {
  const a = accessOf(role);
  return a === 'admin' || a === 'hr';
}

export function cleanText(v: unknown, max = NOTE_MAX): string {
  return typeof v === 'string' ? v.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '';
}

export interface StaffMember { id: string; name: string; role: string }

/** Who the note speaks to: every "@Name" that matches a colleague, longest names first so "Ravi Kumar" beats "Ravi". */
export function findMentions(body: string, staff: StaffMember[], authorId?: string): { id: string; name: string }[] {
  let lower = body.toLowerCase();
  const found = new Map<string, { id: string; name: string }>();
  for (const s of [...staff].sort((a, b) => b.name.length - a.name.length)) {
    if (!s.name.trim()) continue;
    const at = `@${s.name.toLowerCase()}`;
    let i = lower.indexOf(at);
    while (i >= 0) {
      const after = lower[i + at.length];
      if (!after || !/[a-z0-9]/.test(after)) break; // "@Ravi" must not match inside "@Ravinder"
      i = lower.indexOf(at, i + 1);
    }
    if (i < 0) continue;
    // Blank the match out, so "@Ravi Kumar" is not also read as "@Ravi".
    lower = lower.slice(0, i) + ' '.repeat(at.length) + lower.slice(i + at.length);
    if (s.id !== authorId) found.set(s.id, { id: s.id, name: s.name });
  }
  return [...found.values()];
}

// --- Follow-up times ---

const DAY_MS = 86_400_000;

/** A due time the person chose: a real date, not long gone and not years away. */
export function parseDueAt(v: unknown, now = new Date()): { ok: true; iso: string } | { ok: false; error: string } {
  if (typeof v !== 'string' || !v) return { ok: false, error: 'Choose when to be reminded.' };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'That date and time is not valid.' };
  if (d.getTime() < now.getTime() - 5 * 60_000) return { ok: false, error: 'Pick a time that is still ahead.' };
  if (d.getTime() > now.getTime() + 400 * DAY_MS) return { ok: false, error: 'Pick a time within the next year.' };
  return { ok: true, iso: d.toISOString() };
}

/** Open follow-ups that are due and whose owner has not been told yet. */
export function dueToTell(followUps: FollowUp[], now = new Date()): FollowUp[] {
  return followUps.filter((f) => f.status === 'open' && !f.notified_at && new Date(f.due_at).getTime() <= now.getTime());
}

export type DueBucket = 'overdue' | 'today' | 'upcoming';

/** Where an open follow-up sits for a person in India time: late, due today, or later. */
export function bucketOf(dueAt: string, now = new Date()): DueBucket {
  if (new Date(dueAt).getTime() < now.getTime()) return 'overdue';
  return istDay(dueAt) === istDay(now.toISOString()) ? 'today' : 'upcoming';
}

function istDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

// --- Ownership ---

export interface Actor { id: string; name: string; role: string }

export interface Outcome {
  ownership: CandidateOwnership;
  events: Omit<WorkspaceEvent, 'id' | 'school_id' | 'candidate_id' | 'created_at'>[];
  tell: { user_id: string; kind: AppNotification['kind']; title: string; body: string }[];
  /** Open follow-ups move to this person (the new owner). */
  moveFollowUpsTo?: { id: string; name: string };
  error?: { message: string; status: number };
}

export type OwnershipAction =
  | { type: 'take' }
  | { type: 'assign'; to: StaffMember }
  | { type: 'handover'; to: StaffMember; note: string }
  | { type: 'ask'; note: string }
  | { type: 'respond'; accept: boolean; reason?: string }
  | { type: 'cancel' }
  | { type: 'release' };

const fail = (o: CandidateOwnership, message: string, status = 400): Outcome => ({ ownership: o, events: [], tell: [], error: { message, status } });
const person = (a: Actor) => ({ id: a.id, name: a.name, role: a.role });
const short = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A handover nobody answered in time goes back to how it was. Returns the cleared record, or null if nothing expired. */
export function expireHandover(o: CandidateOwnership, now = new Date()): Outcome | null {
  const h = o.handover;
  if (!h || new Date(h.expires_at).getTime() > now.getTime()) return null;
  const next: CandidateOwnership = { ...o, handover: undefined };
  return {
    ownership: next,
    events: [{ kind: 'handover_expired', by: { id: 'system', name: 'The app', role: 'SYSTEM' }, from: h.from, to: h.to, text: 'Nobody answered in time.' }],
    tell: [{
      user_id: h.requested_by.id, kind: 'handover_decided', title: 'No answer to your handover request',
      body: h.kind === 'give' ? `${h.to.name} did not answer in ${HANDOVER_HOURS} hours. The candidate stays with you.` : `${h.from.name} did not answer in ${HANDOVER_HOURS} hours. Nothing changed.`,
    }],
  };
}

/** Applies one ownership action under the rules. Pure: the caller saves the result. */
export function applyOwnershipAction(current: CandidateOwnership, action: OwnershipAction, actor: Actor, candidateName: string, now = new Date()): Outcome {
  const o = current;
  const isAdmin = accessOf(actor.role) === 'admin';
  const mayOwn = canOwn(actor.role);
  const me = { id: actor.id, name: actor.name };
  const owner = o.owner;
  const pending = o.handover;

  switch (action.type) {
    case 'take': {
      if (!mayOwn) return fail(o, 'Only HR or the school admin can take a candidate.', 403);
      if (pending) return fail(o, 'A handover is waiting for an answer. Settle it first.', 409);
      if (owner?.id === actor.id) return fail(o, 'This candidate is already yours.', 409);
      if (owner) return fail(o, `${owner.name} is responsible for this candidate. Ask them to hand it over.`, 409);
      return {
        ownership: { ...o, owner: { ...me, since: now.toISOString() } },
        events: [{ kind: 'taken', by: person(actor), to: me }],
        tell: [],
      };
    }

    case 'assign': {
      if (!isAdmin) return fail(o, 'Only the school admin can assign a candidate directly. Hand it over, or ask to take over.', 403);
      if (!canOwn(action.to.role)) return fail(o, 'Only HR or the school admin can be responsible for a candidate.', 400);
      if (owner?.id === action.to.id) return fail(o, `${action.to.name} already has this candidate.`, 409);
      const to = { id: action.to.id, name: action.to.name };
      const tell: Outcome['tell'] = [{ user_id: to.id, kind: 'candidate_assigned', title: `${candidateName} was given to you`, body: `${actor.name} made you responsible for this candidate.` }];
      if (owner && owner.id !== actor.id) tell.push({ user_id: owner.id, kind: 'candidate_assigned', title: `${candidateName} moved to ${to.name}`, body: `${actor.name} reassigned this candidate. Your open follow-ups moved with it.` });
      return {
        ownership: { ...o, owner: { ...to, since: now.toISOString() }, handover: undefined },
        events: [{ kind: owner ? 'admin_reassigned' : 'assigned', by: person(actor), from: owner ? { id: owner.id, name: owner.name } : undefined, to }],
        tell: tell.filter((t) => t.user_id !== actor.id),
        moveFollowUpsTo: to,
      };
    }

    case 'handover': {
      if (!owner || owner.id !== actor.id) return fail(o, 'Only the person responsible can hand this candidate over.', 403);
      if (pending) return fail(o, 'A handover is already waiting for an answer.', 409);
      if (!canOwn(action.to.role)) return fail(o, 'Hand it to an HR or the school admin.', 400);
      if (action.to.id === actor.id) return fail(o, 'Choose someone else.', 400);
      if (action.note.length < HANDOVER_NOTE_MIN) return fail(o, 'Write a short handover note: what is pending and what the candidate asked for.', 400);
      const to = { id: action.to.id, name: action.to.name };
      const expires = new Date(now.getTime() + HANDOVER_HOURS * 3_600_000).toISOString();
      return {
        ownership: { ...o, handover: { id: `ho_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, kind: 'give', from: { id: owner.id, name: owner.name }, to, requested_by: me, responder_id: to.id, note: action.note, requested_at: now.toISOString(), expires_at: expires } },
        events: [{ kind: 'handover_requested', by: person(actor), from: { id: owner.id, name: owner.name }, to, text: action.note }],
        tell: [{ user_id: to.id, kind: 'handover_request', title: `${actor.name} wants to hand you ${candidateName}`, body: `Open the candidate to accept or decline. "${short(action.note)}"` }],
      };
    }

    case 'ask': {
      if (!mayOwn) return fail(o, 'Only HR or the school admin can ask to take over a candidate.', 403);
      if (!owner) return fail(o, 'Nobody is responsible yet. You can take this candidate.', 409);
      if (owner.id === actor.id) return fail(o, 'This candidate is already yours.', 409);
      if (pending) return fail(o, 'A handover is already waiting for an answer.', 409);
      if (action.note.length < HANDOVER_NOTE_MIN) return fail(o, 'Say why you want to take this candidate over.', 400);
      const expires = new Date(now.getTime() + HANDOVER_HOURS * 3_600_000).toISOString();
      return {
        ownership: { ...o, handover: { id: `ho_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, kind: 'ask', from: { id: owner.id, name: owner.name }, to: me, requested_by: me, responder_id: owner.id, note: action.note, requested_at: now.toISOString(), expires_at: expires } },
        events: [{ kind: 'handover_requested', by: person(actor), from: { id: owner.id, name: owner.name }, to: me, text: action.note }],
        tell: [{ user_id: owner.id, kind: 'handover_request', title: `${actor.name} asks to take over ${candidateName}`, body: `Open the candidate to allow or decline. "${short(action.note)}"` }],
      };
    }

    case 'respond': {
      if (!pending) return fail(o, 'There is nothing waiting for an answer.', 409);
      if (pending.responder_id !== actor.id) return fail(o, `Only ${pending.responder_id === pending.to.id ? pending.to.name : pending.from.name} can answer this.`, 403);
      const reason = (action.reason ?? '').trim();
      if (!action.accept && reason.length < HANDOVER_NOTE_MIN) return fail(o, 'Say why you are declining.', 400);
      if (action.accept) {
        return {
          ownership: { ...o, owner: { ...pending.to, since: now.toISOString() }, handover: undefined },
          events: [{ kind: 'handover_accepted', by: person(actor), from: pending.from, to: pending.to }],
          tell: [{ user_id: pending.requested_by.id, kind: 'handover_decided', title: `${actor.name} accepted`, body: `${pending.to.name} is now responsible for ${candidateName}.` }],
          moveFollowUpsTo: pending.to,
        };
      }
      return {
        ownership: { ...o, handover: undefined },
        events: [{ kind: 'handover_declined', by: person(actor), from: pending.from, to: pending.to, text: reason }],
        tell: [{ user_id: pending.requested_by.id, kind: 'handover_decided', title: `${actor.name} declined`, body: `${candidateName} stays with ${pending.from.name}. "${short(reason)}"` }],
      };
    }

    case 'cancel': {
      if (!pending) return fail(o, 'There is nothing waiting to cancel.', 409);
      if (pending.requested_by.id !== actor.id && !isAdmin) return fail(o, 'Only the person who asked can cancel this.', 403);
      return {
        ownership: { ...o, handover: undefined },
        events: [{ kind: 'handover_cancelled', by: person(actor), from: pending.from, to: pending.to }],
        tell: pending.responder_id === actor.id ? [] : [{ user_id: pending.responder_id, kind: 'handover_decided', title: 'A handover request was cancelled', body: `${actor.name} cancelled the request about ${candidateName}.` }],
      };
    }

    case 'release': {
      if (!owner) return fail(o, 'Nobody is responsible for this candidate.', 409);
      if (owner.id !== actor.id && !isAdmin) return fail(o, 'Only the person responsible, or the school admin, can let go of a candidate.', 403);
      return {
        ownership: { ...o, owner: undefined, handover: undefined },
        events: [{ kind: 'released', by: person(actor), from: { id: owner.id, name: owner.name } }],
        tell: owner.id !== actor.id ? [{ user_id: owner.id, kind: 'candidate_assigned', title: `${candidateName} was taken off you`, body: `${actor.name} set this candidate free for someone else to take.` }] : [],
      };
    }
  }
}

/** What each event reads as in the timeline. */
export function describeEvent(e: Pick<WorkspaceEvent, 'kind' | 'by' | 'from' | 'to' | 'text'>): string {
  switch (e.kind) {
    case 'taken': return `${e.by.name} took this candidate.`;
    case 'assigned': return `${e.by.name} assigned this candidate to ${e.to?.name}.`;
    case 'admin_reassigned': return `${e.by.name} moved this candidate from ${e.from?.name} to ${e.to?.name}.`;
    case 'handover_requested': return e.from?.id === e.by.id ? `${e.by.name} asked ${e.to?.name} to take this candidate over.` : `${e.by.name} asked to take this candidate over from ${e.from?.name}.`;
    case 'handover_accepted': return `${e.by.name} accepted. ${e.to?.name} is now responsible.`;
    case 'handover_declined': return `${e.by.name} declined the handover.`;
    case 'handover_cancelled': return `${e.by.name} cancelled the handover request.`;
    case 'handover_expired': return 'The handover request was not answered in time and was closed.';
    case 'released': return `${e.by.name} let go of this candidate.`;
  }
}
