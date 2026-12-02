import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, auditAsStaff, requireSchoolAccess } from '@/lib/auth';
import { accessOf } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';
import type { UserRole } from '@/lib/types';
import {
  applyOwnershipAction, canOwn, canWriteNotes, cleanText, isNoteKind, parseDueAt,
  type OwnershipAction,
} from '@/lib/workspace';
import {
  addNote, candidateHref, newFollowUp, ownershipOf, saveOutcome, sweepWorkspace, tell, verifyNotes, workspaceStaff,
} from '@/lib/workspaceServer';

/**
 * The candidate's shared workspace.
 *   GET   → notes, ownership, follow-ups and the team, for this candidate
 *   POST  { action: 'note' | 'take' | 'assign' | 'handover' | 'ask' | 'respond' | 'cancel' | 'release'
 *                 | 'follow_up' | 'follow_up_done' | 'follow_up_move' | 'follow_up_cancel', … }
 *
 * There is no way to edit or delete a note here or anywhere else.
 */

// Everyone who works on hiring takes part. Candidates never reach this route.
const TEAM: UserRole[] = ['SCHOOL_ADMIN', 'HR', 'REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'];
const schoolIdParam = (req: NextRequest) => new URL(req.url).searchParams.get('school_id');

function viewFor(schoolId: string, candidateId: string, meId: string, role: string) {
  const ownership = ownershipOf(schoolId, candidateId);
  const notes = db.getCandidateNotes(schoolId, candidateId);
  return {
    notes,
    events: db.getWorkspaceEvents(schoolId, candidateId),
    follow_ups: db.getFollowUps(schoolId, { candidateId }).sort((a, b) => a.due_at.localeCompare(b.due_at)),
    owner: ownership.owner ?? null,
    handover: ownership.handover ?? null,
    staff: workspaceStaff(schoolId),
    intact: verifyNotes(notes).ok,
    me: { id: meId, role, can_write: canWriteNotes(role), can_own: canOwn(role), is_admin: accessOf(role) === 'admin' },
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(schoolIdParam(req), { anyOf: TEAM });
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found.' }, { status: 404 });
    sweepWorkspace(ctx.schoolId, ctx.user.id);
    return NextResponse.json(viewFor(ctx.schoolId, id, ctx.user.id, ctx.role));
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the workspace.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await requireSchoolAccess(schoolIdParam(req), { anyOf: TEAM });
    const candidate = db.getCandidateById(ctx.schoolId, id);
    if (!candidate) return NextResponse.json({ error: 'Candidate not found.' }, { status: 404 });
    const rl = checkRateLimit(req, 'workspace', { max: 240, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'That is a lot of changes in an hour. Try again shortly.' }, { status: 429 });

    const body = await req.json().catch(() => ({}));
    const actor = { id: ctx.user.id, name: ctx.user.name, role: ctx.role as string };
    const me = { id: ctx.user.id, name: ctx.user.name };
    const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
    const done = () => NextResponse.json(viewFor(ctx.schoolId, id, ctx.user.id, ctx.role));
    const staff = workspaceStaff(ctx.schoolId);
    const staffById = (sid: unknown) => (typeof sid === 'string' ? staff.find((s) => s.id === sid) : undefined);
    const action = body.action as string;

    // ---- Notes ----
    if (action === 'note') {
      if (!canWriteNotes(ctx.role)) return bad('Your role cannot write notes.', 403);
      const text = cleanText(body.body);
      if (text.length < 2) return bad('Write the note first.');
      if (!isNoteKind(body.kind) || body.kind === 'correction') return bad('Choose what kind of note this is.');
      let replyTo: string | undefined;
      if (body.reply_to !== undefined) {
        const parent = typeof body.reply_to === 'string' ? db.getCandidateNote(body.reply_to) : undefined;
        if (!parent || parent.candidate_id !== id || parent.school_id !== ctx.schoolId) return bad('The note you are answering was not found.', 404);
        replyTo = parent.id;
      }
      let due: string | undefined;
      if (body.remind_at) {
        const p = parseDueAt(body.remind_at);
        if (!p.ok) return bad(p.error);
        due = p.iso;
      }
      const note = addNote({ schoolId: ctx.schoolId, candidateId: id, kind: body.kind, body: text, author: actor, replyTo });
      if (due) {
        const owner = ownershipOf(ctx.schoolId, id).owner;
        const forOwner = body.remind_owner === true && owner && owner.id !== me.id;
        newFollowUp({
          schoolId: ctx.schoolId, candidateId: id, noteId: note.id,
          owner: forOwner ? { id: owner.id, name: owner.name } : me, setBy: me, dueAt: due,
          text: cleanText(body.remind_text, 200) || text.slice(0, 120),
        });
      }
      // Tell the people it concerns: whoever was tagged, and the person responsible if someone else wrote.
      const told = new Set<string>();
      for (const m of note.mentions ?? []) {
        told.add(m.id);
        tell(ctx.schoolId, m.id, 'note_mention', `${ctx.user.name} mentioned you on ${candidate.name}`, text.slice(0, 140), candidateHref(id));
      }
      const owner = ownershipOf(ctx.schoolId, id).owner;
      if (owner && owner.id !== me.id && !told.has(owner.id)) {
        tell(ctx.schoolId, owner.id, 'note_mention', `New note on ${candidate.name}`, `${ctx.user.name}: ${text.slice(0, 120)}`, candidateHref(id));
      }
      auditAsStaff(ctx, ctx.schoolId, { action: 'CANDIDATE_NOTE', resource: `Candidate: ${candidate.name}`, details: `${ctx.user.name} added a note (${note.kind}) to ${candidate.name}'s workspace.` });
      return done();
    }

    if (action === 'correct') {
      if (!canWriteNotes(ctx.role)) return bad('Your role cannot write notes.', 403);
      const original = typeof body.note_id === 'string' ? db.getCandidateNote(body.note_id) : undefined;
      if (!original || original.candidate_id !== id || original.school_id !== ctx.schoolId) return bad('That note was not found.', 404);
      const text = cleanText(body.body);
      if (text.length < 2) return bad('Write what the correct information is.');
      addNote({ schoolId: ctx.schoolId, candidateId: id, kind: 'correction', body: text, author: actor, corrects: original.id });
      auditAsStaff(ctx, ctx.schoolId, { action: 'CANDIDATE_NOTE_CORRECTED', resource: `Candidate: ${candidate.name}`, details: `${ctx.user.name} added a correction to note ${original.seq} on ${candidate.name}. The original is kept.` });
      return done();
    }

    // ---- Who is responsible ----
    if (['take', 'assign', 'handover', 'ask', 'respond', 'cancel', 'release'].includes(action)) {
      let step: OwnershipAction;
      if (action === 'take') step = { type: 'take' };
      else if (action === 'release') step = { type: 'release' };
      else if (action === 'cancel') step = { type: 'cancel' };
      else if (action === 'respond') step = { type: 'respond', accept: body.accept === true, reason: cleanText(body.reason, 300) };
      else if (action === 'ask') step = { type: 'ask', note: cleanText(body.note, 400) };
      else {
        const to = staffById(body.user_id);
        if (!to) return bad('Choose a person from the team.');
        step = action === 'assign' ? { type: 'assign', to } : { type: 'handover', to, note: cleanText(body.note, 600) };
      }
      const outcome = applyOwnershipAction(ownershipOf(ctx.schoolId, id), step, actor, candidate.name);
      if (outcome.error) return bad(outcome.error.message, outcome.error.status);
      saveOutcome(ctx.schoolId, id, candidate.name, outcome, actor);
      auditAsStaff(ctx, ctx.schoolId, { action: `CANDIDATE_OWNER_${action.toUpperCase()}`, resource: `Candidate: ${candidate.name}`, details: `${ctx.user.name}: ${action} on ${candidate.name}.` });
      return done();
    }

    // ---- Follow-ups ----
    if (action === 'follow_up') {
      if (!canWriteNotes(ctx.role)) return bad('Your role cannot set follow-ups.', 403);
      const p = parseDueAt(body.due_at);
      if (!p.ok) return bad(p.error);
      const text = cleanText(body.text, 200);
      if (text.length < 2) return bad('Say what to follow up on.');
      const owner = ownershipOf(ctx.schoolId, id).owner;
      const forOwner = body.for_owner === true && owner && owner.id !== me.id;
      newFollowUp({ schoolId: ctx.schoolId, candidateId: id, owner: forOwner ? { id: owner.id, name: owner.name } : me, setBy: me, dueAt: p.iso, text });
      return done();
    }

    if (action === 'follow_up_done' || action === 'follow_up_move' || action === 'follow_up_cancel') {
      const f = typeof body.follow_up_id === 'string' ? db.getFollowUp(body.follow_up_id) : undefined;
      if (!f || f.candidate_id !== id || f.school_id !== ctx.schoolId) return bad('That follow-up was not found.', 404);
      if (f.status !== 'open') return bad('That follow-up is already closed.', 409);
      const isAdmin = accessOf(ctx.role) === 'admin';
      const mine = f.owner.id === me.id;
      const now = new Date().toISOString();
      if (action === 'follow_up_done') {
        if (!mine && !isAdmin) return bad('Only the person it belongs to can mark it done.', 403);
        const outcomeText = cleanText(body.outcome, 600);
        if (outcomeText.length < 2) return bad('Write what happened, so it is on record.');
        const note = addNote({ schoolId: ctx.schoolId, candidateId: id, kind: 'call', body: `Follow-up done: ${f.text}\n${outcomeText}`, author: actor, followUpId: f.id });
        db.updateFollowUp(f.id, { status: 'done', done_at: now, outcome_note_id: note.id, history: [...f.history, { at: now, by: me.name, action: 'done' }] });
      } else if (action === 'follow_up_move') {
        if (!mine && !isAdmin && f.set_by.id !== me.id) return bad('Only the person it belongs to can change the time.', 403);
        const p = parseDueAt(body.due_at);
        if (!p.ok) return bad(p.error);
        db.updateFollowUp(f.id, { due_at: p.iso, notified_at: undefined, history: [...f.history, { at: now, by: me.name, action: 'rescheduled', detail: `Moved from ${f.due_at} to ${p.iso}.` }] });
      } else {
        if (!mine && !isAdmin && f.set_by.id !== me.id) return bad('Only the person it belongs to can cancel it.', 403);
        db.updateFollowUp(f.id, { status: 'cancelled', history: [...f.history, { at: now, by: me.name, action: 'cancelled' }] });
      }
      return done();
    }

    return bad('Unknown action.');
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save that.' }, { status: 500 });
  }
}
