import { db } from './db';
import { applyOwnershipAction, canOwn, type Actor } from './workspace';
import { saveOutcome } from './workspaceServer';
import type { Candidate, CandidateOwnership, School } from './types';

/**
 * Automatic assignment: new candidates are handed to the school's recruiters one by one,
 * an equal share each. The school admin picks who is in the rotation and can pause someone
 * (on leave). Assigning goes through the same ownership rules as assigning by hand, so the
 * timeline records it and the recruiter is told.
 */

export type AutoAssignSetting = NonNullable<School['auto_assign']>;

export const AUTO_ACTOR: Actor = { id: 'system', name: 'Automatic assignment', role: 'SCHOOL_ADMIN' };

/** Candidates still being worked on: not hired, not turned down. */
export function isOpenCandidate(c: Pick<Candidate, 'status' | 'shortlist_status'>): boolean {
  return c.status !== 'hired' && c.status !== 'rejected' && c.shortlist_status !== 'rejected';
}

/** How many open candidates each person has now. */
export function openLoad(candidates: Pick<Candidate, 'id' | 'status' | 'shortlist_status'>[], ownerships: Pick<CandidateOwnership, 'candidate_id' | 'owner'>[]): Record<string, number> {
  const open = new Set(candidates.filter(isOpenCandidate).map((c) => c.id));
  const load: Record<string, number> = {};
  for (const o of ownerships) {
    if (o.owner && open.has(o.candidate_id)) load[o.owner.id] = (load[o.owner.id] ?? 0) + 1;
  }
  return load;
}

/**
 * Who gets the next candidate. `eligible` is the rotation order (paused and unfit people already left out
 * by the caller via `skip`). Starting after `lastIndex`, the person with the fewest open candidates wins;
 * when counts are equal the rotation decides, so with equal loads it goes R1, R2, R1, R2...
 * Returns the index into `userIds` (to save as last_index), or null when nobody can take one.
 */
export function pickNext(userIds: string[], skip: Set<string>, lastIndex: number, load: Record<string, number>): { id: string; index: number } | null {
  const n = userIds.length;
  if (!n) return null;
  let best: { id: string; index: number } | null = null;
  for (let step = 1; step <= n; step++) {
    const index = ((lastIndex + step) % n + n) % n;
    const id = userIds[index];
    if (skip.has(id)) continue;
    if (!best || (load[id] ?? 0) < (load[best.id] ?? 0)) best = { id, index };
  }
  return best;
}

/** The recruiters actually in the rotation: chosen, not paused, and still on the team in a role that can own. */
export function rotationOf(setting: AutoAssignSetting | undefined, staff: { id: string; role: string }[]): { ids: string[]; skip: Set<string> } {
  const ids = setting?.user_ids ?? [];
  const paused = new Set(setting?.paused_ids ?? []);
  const okay = new Set(staff.filter((u) => canOwn(u.role)).map((u) => u.id));
  const skip = new Set(ids.filter((id) => paused.has(id) || !okay.has(id)));
  return { ids, skip };
}

/**
 * Hands one candidate to the next recruiter, when the school has this switched on and the candidate
 * has nobody yet. Never throws: an application must not fail because of assignment.
 * Returns the person it went to, or null.
 */
export function maybeAutoAssign(schoolId: string, candidateId: string): { id: string; name: string } | null {
  try {
    const school = db.getSchoolById(schoolId);
    const setting = school?.auto_assign;
    if (!setting?.enabled) return null;
    const candidate = db.getCandidateById(schoolId, candidateId);
    if (!candidate) return null;
    if (candidate.lead && candidate.lead.status !== 'moved') return null; // still a lead
    const current = db.getOwnership(candidateId) ?? { candidate_id: candidateId, school_id: schoolId };
    if (current.owner || current.handover) return null;

    const staff = db.getUsersBySchool(schoolId);
    const { ids, skip } = rotationOf(setting, staff);
    const load = openLoad(db.getCandidatesBySchool(schoolId, { leads: 'include', notResponding: 'include' }), db.getOwnerships(schoolId));
    const pick = pickNext(ids, skip, setting.last_index ?? -1, load);
    if (!pick) return null;
    const user = staff.find((u) => u.id === pick.id);
    if (!user) return null;

    const outcome = applyOwnershipAction(current, { type: 'assign', to: { id: user.id, name: user.name, role: user.role } }, AUTO_ACTOR, candidate.name);
    if (outcome.error) return null;
    saveOutcome(schoolId, candidateId, candidate.name, outcome, AUTO_ACTOR);
    db.updateSchool(schoolId, { auto_assign: { ...setting, last_index: pick.index } });
    db.addAuditLog({
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      school_id: schoolId,
      actor_id: 'system',
      actor_name: AUTO_ACTOR.name,
      actor_role: 'SCHOOL_ADMIN',
      action: 'CANDIDATE_AUTO_ASSIGNED',
      resource: `Candidate: ${candidate.name}`,
      details: `Automatically assigned to ${user.name}.`,
      timestamp: new Date().toISOString(),
    });
    return { id: user.id, name: user.name };
  } catch (e) {
    console.error('Automatic assignment failed', e);
    return null;
  }
}

/** Assigns every open candidate who has nobody yet, oldest first. Returns how many were handed out. */
export function assignUnassignedNow(schoolId: string): { assigned: number; left: number } {
  const owned = new Set(db.getOwnerships(schoolId).filter((o) => o.owner).map((o) => o.candidate_id));
  const todo = db.getCandidatesBySchool(schoolId)
    .filter((c) => !owned.has(c.id) && isOpenCandidate(c))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  let assigned = 0;
  for (const c of todo) if (maybeAutoAssign(schoolId, c.id)) assigned++;
  return { assigned, left: todo.length - assigned };
}
