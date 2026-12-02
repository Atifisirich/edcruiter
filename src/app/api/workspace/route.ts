import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { bucketOf } from '@/lib/workspace';
import { sweepWorkspace } from '@/lib/workspaceServer';
import type { UserRole } from '@/lib/types';

/**
 * A person's own view across all candidates, for "My follow-ups" and the badges on the candidate list.
 *   GET ?school_id=…
 */
const TEAM: UserRole[] = ['SCHOOL_ADMIN', 'HR', 'REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'];
const SEES_TEAM: string[] = ['SCHOOL_ADMIN', 'SUPER_ADMIN', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'];

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: TEAM });
    const now = new Date();
    sweepWorkspace(ctx.schoolId, ctx.user.id, now);

    const candidates = db.getCandidatesBySchool(ctx.schoolId);
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const lookup = (id: string) => db.getCandidateById(ctx.schoolId, id) ?? byId.get(id);
    const ownerships = db.getOwnerships(ctx.schoolId);
    const followUps = db.getFollowUps(ctx.schoolId);
    const open = followUps.filter((f) => f.status === 'open');

    const withCandidate = (f: (typeof followUps)[number]) => {
      const c = lookup(f.candidate_id);
      return c ? { ...f, candidate_name: c.name, candidate_phone: c.phone, bucket: f.status === 'open' ? bucketOf(f.due_at, now) : undefined } : null;
    };

    const mine = followUps.filter((f) => f.owner.id === ctx.user.id);
    const my_follow_ups = [
      ...mine.filter((f) => f.status === 'open').sort((a, b) => a.due_at.localeCompare(b.due_at)),
      ...mine.filter((f) => f.status === 'done').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '')).slice(0, 15),
    ].map(withCandidate).filter((x): x is NonNullable<typeof x> => !!x);

    const my_candidates = ownerships.filter((o) => o.owner?.id === ctx.user.id).map((o) => {
      const c = lookup(o.candidate_id);
      if (!c) return null;
      const next = open.filter((f) => f.candidate_id === c.id).sort((a, b) => a.due_at.localeCompare(b.due_at))[0];
      return { id: c.id, name: c.name, phone: c.phone, subject: c.applied_subject, since: o.owner!.since, next_due: next?.due_at ?? null };
    }).filter((x): x is NonNullable<typeof x> => !!x);

    const handovers = ownerships.filter((o) => o.handover && o.handover.responder_id === ctx.user.id).map((o) => {
      const c = lookup(o.candidate_id);
      return c ? { candidate_id: c.id, candidate_name: c.name, ...o.handover! } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x);

    // One small record per candidate for the list: who is responsible and the next follow-up.
    const badges: Record<string, { owner?: { id: string; name: string }; pending?: boolean; next_due?: string; overdue?: boolean; open: number }> = {};
    for (const o of ownerships) {
      if (o.owner || o.handover) badges[o.candidate_id] = { owner: o.owner ? { id: o.owner.id, name: o.owner.name } : undefined, pending: !!o.handover, open: 0 };
    }
    for (const f of open) {
      const b = (badges[f.candidate_id] ??= { open: 0 });
      b.open += 1;
      if (!b.next_due || f.due_at < b.next_due) { b.next_due = f.due_at; b.overdue = new Date(f.due_at).getTime() < now.getTime(); }
    }

    const owned = new Set(ownerships.filter((o) => o.owner).map((o) => o.candidate_id));
    const unassigned = candidates.filter((c) => !owned.has(c.id) && c.status !== 'rejected' && c.status !== 'hired').length;

    let team: { id: string; name: string; candidates: number; open: number; overdue: number }[] | undefined;
    if (SEES_TEAM.includes(ctx.role)) {
      const rows = new Map<string, { id: string; name: string; candidates: number; open: number; overdue: number }>();
      const row = (id: string, name: string) => rows.get(id) ?? (rows.set(id, { id, name, candidates: 0, open: 0, overdue: 0 }), rows.get(id)!);
      for (const o of ownerships) if (o.owner && lookup(o.candidate_id)) row(o.owner.id, o.owner.name).candidates += 1;
      for (const f of open) {
        const r = row(f.owner.id, f.owner.name);
        r.open += 1;
        if (new Date(f.due_at).getTime() < now.getTime()) r.overdue += 1;
      }
      team = [...rows.values()].sort((a, b) => b.overdue - a.overdue || b.candidates - a.candidates);
    }

    return NextResponse.json({ my_follow_ups, my_candidates, handovers, badges, unassigned, team });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load your follow-ups.' }, { status: 500 });
  }
}
