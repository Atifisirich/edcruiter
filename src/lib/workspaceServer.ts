import { createHash } from 'crypto';
import { db } from './db';
import type { CandidateNote, CandidateOwnership, FollowUp, NoteKind, WorkspaceEvent } from './types';
import { accessOf } from './permissions';
import { dueToTell, expireHandover, findMentions, type Actor, type Outcome, type StaffMember } from './workspace';

/** Server-only parts of the workspace: the note chain, saving outcomes, and the checks that run when people open the app. */

const newId = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const GENESIS = 'start';

export function hashNote(prev: string, n: Pick<CandidateNote, 'id' | 'school_id' | 'candidate_id' | 'seq' | 'kind' | 'body' | 'created_at' | 'reply_to' | 'corrects'> & { author_id: string }): string {
  return createHash('sha256')
    .update([prev, n.id, n.school_id, n.candidate_id, n.seq, n.kind, n.author_id, n.created_at, n.reply_to ?? '', n.corrects ?? '', n.body].join('␟'))
    .digest('hex');
}

/** Whether a candidate's notes are exactly as they were written. `brokenAt` is the first note that does not match. */
export function verifyNotes(notes: CandidateNote[]): { ok: boolean; brokenAt?: number } {
  let prev = GENESIS;
  for (const n of [...notes].sort((a, b) => a.seq - b.seq)) {
    if (n.prev_hash !== prev || n.hash !== hashNote(prev, { ...n, author_id: n.author.id })) return { ok: false, brokenAt: n.seq };
    prev = n.hash;
  }
  return { ok: true };
}

/** Everyone at the school who can take part in the workspace. */
export function workspaceStaff(schoolId: string): StaffMember[] {
  return db.getUsersBySchool(schoolId)
    .filter((u) => accessOf(u.role) !== null)
    .map((u) => ({ id: u.id, name: u.name, role: u.role }));
}

export function addNote(args: {
  schoolId: string; candidateId: string; kind: NoteKind; body: string; author: Actor;
  replyTo?: string; corrects?: string; followUpId?: string;
}): CandidateNote {
  const existing = db.getCandidateNotes(args.schoolId, args.candidateId);
  const last = existing[existing.length - 1];
  const id = newId('note');
  const seq = (last?.seq ?? 0) + 1;
  const created_at = new Date().toISOString();
  const prev_hash = last?.hash ?? GENESIS;
  const mentions = findMentions(args.body, workspaceStaff(args.schoolId), args.author.id);
  const note: CandidateNote = {
    id, school_id: args.schoolId, candidate_id: args.candidateId, seq, kind: args.kind, body: args.body,
    author: { id: args.author.id, name: args.author.name, role: args.author.role },
    created_at,
    ...(args.replyTo ? { reply_to: args.replyTo } : {}),
    ...(args.corrects ? { corrects: args.corrects } : {}),
    ...(mentions.length ? { mentions } : {}),
    ...(args.followUpId ? { follow_up_id: args.followUpId } : {}),
    prev_hash,
    hash: hashNote(prev_hash, { id, school_id: args.schoolId, candidate_id: args.candidateId, seq, kind: args.kind, body: args.body, created_at, reply_to: args.replyTo, corrects: args.corrects, author_id: args.author.id }),
  };
  return db.addCandidateNote(note);
}

export function tell(schoolId: string, userId: string, kind: 'note_mention' | 'handover_request' | 'handover_decided' | 'candidate_assigned' | 'follow_up_due', title: string, body: string, href: string) {
  db.addNotification({ id: newId('ntf'), school_id: schoolId, user_id: userId, kind, title, body, href, created_at: new Date().toISOString() });
}

export const candidateHref = (candidateId: string) => `/admin/candidates/${candidateId}`;

/** Saves what an ownership action decided: the new record, its timeline lines, the notices, and moved follow-ups. */
export function saveOutcome(schoolId: string, candidateId: string, candidateName: string, outcome: Outcome, actor: Actor): void {
  db.saveOwnership({ ...outcome.ownership, candidate_id: candidateId, school_id: schoolId });
  const now = new Date().toISOString();
  for (const e of outcome.events) {
    db.addWorkspaceEvent({ ...e, id: newId('wev'), school_id: schoolId, candidate_id: candidateId, created_at: now } as WorkspaceEvent);
  }
  for (const t of outcome.tell) tell(schoolId, t.user_id, t.kind as Parameters<typeof tell>[2], t.title, t.body, candidateHref(candidateId));
  if (outcome.moveFollowUpsTo) {
    const to = outcome.moveFollowUpsTo;
    for (const f of db.getFollowUps(schoolId, { candidateId })) {
      if (f.status === 'open' && f.owner.id !== to.id) {
        db.updateFollowUp(f.id, {
          owner: to, notified_at: undefined,
          history: [...f.history, { at: now, by: actor.name, action: 'moved', detail: `Moved from ${f.owner.name} to ${to.name} with the candidate.` }],
        });
      }
    }
  }
  void candidateName;
}

/**
 * Housekeeping that runs whenever someone's bell checks in: handovers nobody answered are closed,
 * and the person's own follow-ups that have come due are told to them, once.
 */
export function sweepWorkspace(schoolId: string, userId: string, now = new Date()): void {
  for (const o of db.getOwnerships(schoolId)) {
    const expired = expireHandover(o, now);
    if (!expired) continue;
    const c = db.getCandidateById(schoolId, o.candidate_id);
    saveOutcome(schoolId, o.candidate_id, c?.name ?? 'the candidate', expired, { id: 'system', name: 'The app', role: 'SYSTEM' });
  }
  for (const f of dueToTell(db.getFollowUps(schoolId, { ownerId: userId }), now)) {
    const c = db.getCandidateById(schoolId, f.candidate_id);
    tell(schoolId, userId, 'follow_up_due', `Follow up with ${c?.name ?? 'a candidate'}`, f.text, candidateHref(f.candidate_id));
    db.updateFollowUp(f.id, { notified_at: now.toISOString() });
  }
}

export function ownershipOf(schoolId: string, candidateId: string): CandidateOwnership {
  return db.getOwnership(candidateId) ?? { candidate_id: candidateId, school_id: schoolId };
}

export function newFollowUp(args: {
  schoolId: string; candidateId: string; noteId?: string; owner: { id: string; name: string }; setBy: { id: string; name: string }; dueAt: string; text: string;
}): FollowUp {
  const now = new Date().toISOString();
  return db.addFollowUp({
    id: newId('fu'), school_id: args.schoolId, candidate_id: args.candidateId, ...(args.noteId ? { note_id: args.noteId } : {}),
    owner: args.owner, set_by: args.setBy, due_at: args.dueAt, text: args.text, status: 'open', created_at: now,
    history: [{ at: now, by: args.setBy.name, action: 'created', detail: args.owner.id === args.setBy.id ? undefined : `Set for ${args.owner.name}.` }],
  });
}
