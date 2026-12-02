import { describe, expect, it, vi } from 'vitest';
import type { CandidateNote, CandidateOwnership, FollowUp } from './types';
import {
  HANDOVER_HOURS, applyOwnershipAction, bucketOf, canOwn, canWriteNotes, dueToTell, expireHandover, findMentions, parseDueAt,
} from './workspace';

vi.mock('./db', () => ({ db: {} }));

const base: CandidateOwnership = { candidate_id: 'c1', school_id: 's1' };
const asha = { id: 'u_asha', name: 'Asha', role: 'HR' };
const ravi = { id: 'u_ravi', name: 'Ravi', role: 'HR' };
const admin = { id: 'u_admin', name: 'Principal Rao', role: 'SCHOOL_ADMIN' };
const head = { id: 'u_head', name: 'Head', role: 'INSTITUTE_HEAD' };
const NOW = new Date('2026-12-05T10:00:00Z');
const owned = (o = asha): CandidateOwnership => ({ ...base, owner: { id: o.id, name: o.name, since: NOW.toISOString() } });

describe('who may write and own', () => {
  it('lets every hiring role write, but only HR and the admin own', () => {
    for (const r of ['SCHOOL_ADMIN', 'HR', 'REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER']) expect(canWriteNotes(r)).toBe(true);
    expect(canWriteNotes('CANDIDATE')).toBe(false);
    expect(canOwn('HR')).toBe(true);
    expect(canOwn('SCHOOL_ADMIN')).toBe(true);
    expect(canOwn('INSTITUTE_HEAD')).toBe(false);
    expect(canOwn('FINAL_DECISION_MAKER')).toBe(false);
  });
});

describe('taking a candidate', () => {
  it('is instant when nobody owns it', () => {
    const r = applyOwnershipAction(base, { type: 'take' }, asha, 'Mina', NOW);
    expect(r.error).toBeUndefined();
    expect(r.ownership.owner?.id).toBe('u_asha');
    expect(r.events[0].kind).toBe('taken');
  });
  it('is refused when someone else owns it, or the actor is not HR/admin', () => {
    expect(applyOwnershipAction(owned(), { type: 'take' }, ravi, 'Mina', NOW).error?.status).toBe(409);
    expect(applyOwnershipAction(base, { type: 'take' }, head, 'Mina', NOW).error?.status).toBe(403);
    expect(applyOwnershipAction(owned(), { type: 'take' }, asha, 'Mina', NOW).error?.status).toBe(409);
  });
});

describe('handing a candidate to a colleague', () => {
  it('waits for the other person and changes nothing until they accept', () => {
    const r = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday 5pm' }, asha, 'Mina', NOW);
    expect(r.ownership.owner?.id).toBe('u_asha');
    expect(r.ownership.handover?.responder_id).toBe('u_ravi');
    expect(r.tell[0].user_id).toBe('u_ravi');
    expect(new Date(r.ownership.handover!.expires_at).getTime() - NOW.getTime()).toBe(HANDOVER_HOURS * 3_600_000);
  });
  it('needs a note, a real colleague, and the owner to be the one asking', () => {
    expect(applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: '' }, asha, 'Mina', NOW).error).toBeTruthy();
    expect(applyOwnershipAction(owned(), { type: 'handover', to: head, note: 'please take' }, asha, 'Mina', NOW).error).toBeTruthy();
    expect(applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'please take' }, ravi, 'Mina', NOW).error?.status).toBe(403);
  });
  it('moves the candidate when accepted, and only the receiver may answer', () => {
    const pending = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday' }, asha, 'Mina', NOW).ownership;
    expect(applyOwnershipAction(pending, { type: 'respond', accept: true }, admin, 'Mina', NOW).error?.status).toBe(403);
    const yes = applyOwnershipAction(pending, { type: 'respond', accept: true }, ravi, 'Mina', NOW);
    expect(yes.ownership.owner?.id).toBe('u_ravi');
    expect(yes.ownership.handover).toBeUndefined();
    expect(yes.moveFollowUpsTo?.id).toBe('u_ravi');
  });
  it('keeps the candidate with the owner when declined, and asks for a reason', () => {
    const pending = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday' }, asha, 'Mina', NOW).ownership;
    expect(applyOwnershipAction(pending, { type: 'respond', accept: false }, ravi, 'Mina', NOW).error).toBeTruthy();
    const no = applyOwnershipAction(pending, { type: 'respond', accept: false, reason: 'Too many already' }, ravi, 'Mina', NOW);
    expect(no.ownership.owner?.id).toBe('u_asha');
    expect(no.tell[0].user_id).toBe('u_asha');
  });
  it('closes by itself when nobody answers in time', () => {
    const pending = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday' }, asha, 'Mina', NOW).ownership;
    expect(expireHandover(pending, new Date(NOW.getTime() + 47 * 3_600_000))).toBeNull();
    const out = expireHandover(pending, new Date(NOW.getTime() + 49 * 3_600_000))!;
    expect(out.ownership.handover).toBeUndefined();
    expect(out.ownership.owner?.id).toBe('u_asha');
    expect(out.events[0].kind).toBe('handover_expired');
  });
  it('lets only one handover wait at a time', () => {
    const pending = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday' }, asha, 'Mina', NOW).ownership;
    expect(applyOwnershipAction(pending, { type: 'handover', to: admin, note: 'another' }, asha, 'Mina', NOW).error?.status).toBe(409);
  });
});

describe('asking to take over', () => {
  it('goes to the current owner, who decides', () => {
    const r = applyOwnershipAction(owned(), { type: 'ask', note: 'I know the family' }, ravi, 'Mina', NOW);
    expect(r.ownership.handover?.responder_id).toBe('u_asha');
    const yes = applyOwnershipAction(r.ownership, { type: 'respond', accept: true }, asha, 'Mina', NOW);
    expect(yes.ownership.owner?.id).toBe('u_ravi');
  });
  it('can be cancelled by whoever asked', () => {
    const r = applyOwnershipAction(owned(), { type: 'ask', note: 'I know the family' }, ravi, 'Mina', NOW);
    expect(applyOwnershipAction(r.ownership, { type: 'cancel' }, head, 'Mina', NOW).error?.status).toBe(403);
    expect(applyOwnershipAction(r.ownership, { type: 'cancel' }, ravi, 'Mina', NOW).ownership.handover).toBeUndefined();
  });
});

describe('the school admin', () => {
  it('assigns directly, without an answer, and overrides a waiting handover', () => {
    const pending = applyOwnershipAction(owned(), { type: 'handover', to: ravi, note: 'Call back Monday' }, asha, 'Mina', NOW).ownership;
    const r = applyOwnershipAction(pending, { type: 'assign', to: ravi }, admin, 'Mina', NOW);
    expect(r.ownership.owner?.id).toBe('u_ravi');
    expect(r.ownership.handover).toBeUndefined();
    expect(r.events[0].kind).toBe('admin_reassigned');
    expect(r.tell.map((t) => t.user_id).sort()).toEqual(['u_asha', 'u_ravi']);
  });
  it('is the only one who can assign, and only to HR or admin', () => {
    expect(applyOwnershipAction(base, { type: 'assign', to: ravi }, asha, 'Mina', NOW).error?.status).toBe(403);
    expect(applyOwnershipAction(base, { type: 'assign', to: head }, admin, 'Mina', NOW).error).toBeTruthy();
  });
});

describe('mentions', () => {
  const staff = [
    { id: 'a', name: 'Ravi', role: 'HR' }, { id: 'b', name: 'Ravi Kumar', role: 'HR' }, { id: 'c', name: 'Meena', role: 'INSTITUTE_HEAD' },
  ];
  it('picks the longest matching name and never the author', () => {
    expect(findMentions('Please check @Ravi Kumar and @meena', staff).map((m) => m.id).sort()).toEqual(['b', 'c']);
    expect(findMentions('hello @Meena', staff, 'c')).toEqual([]);
  });
  it('does not match inside a longer name', () => {
    expect(findMentions('thanks @Ravinder', staff)).toEqual([]);
  });
});

describe('follow-up times', () => {
  it('accepts a future time and refuses past, far-off and nonsense', () => {
    expect(parseDueAt('2026-12-06T11:30:00Z', NOW).ok).toBe(true);
    expect(parseDueAt('2026-12-01T11:30:00Z', NOW).ok).toBe(false);
    expect(parseDueAt('2029-01-01T00:00:00Z', NOW).ok).toBe(false);
    expect(parseDueAt('soon', NOW).ok).toBe(false);
    expect(parseDueAt(undefined, NOW).ok).toBe(false);
  });
  it('sorts follow-ups into late, today and later in India time', () => {
    expect(bucketOf('2026-12-05T09:00:00Z', NOW)).toBe('overdue');
    expect(bucketOf('2026-12-05T11:00:00Z', NOW)).toBe('today');
    expect(bucketOf('2026-12-06T11:00:00Z', NOW)).toBe('upcoming');
  });
  it('tells only open, due follow-ups that have not been told yet', () => {
    const f = (o: Partial<FollowUp>): FollowUp => ({ id: 'f', school_id: 's', candidate_id: 'c', owner: { id: 'u', name: 'U' }, set_by: { id: 'u', name: 'U' }, due_at: '2026-12-05T09:00:00Z', text: 't', status: 'open', created_at: '', history: [], ...o });
    const list = [f({ id: '1' }), f({ id: '2', notified_at: 'x' }), f({ id: '3', status: 'done' }), f({ id: '4', due_at: '2026-12-09T09:00:00Z' })];
    expect(dueToTell(list, NOW).map((x) => x.id)).toEqual(['1']);
  });
});

describe('the note chain', () => {
  it('detects a note changed after it was written', async () => {
    const { addNote, verifyNotes } = await import('./workspaceServer');
    void addNote;
    const { hashNote } = await import('./workspaceServer');
    const mk = (seq: number, prev: string, body: string): CandidateNote => {
      const n = { id: `n${seq}`, school_id: 's', candidate_id: 'c', seq, kind: 'call' as const, body, created_at: `2026-12-0${seq}T10:00:00Z` };
      return { ...n, author: { id: 'u', name: 'U', role: 'HR' }, prev_hash: prev, hash: hashNote(prev, { ...n, author_id: 'u' }) };
    };
    const n1 = mk(1, 'start', 'Free after 5pm');
    const n2 = mk(2, n1.hash, 'Wants Vikarabad');
    expect(verifyNotes([n1, n2]).ok).toBe(true);
    expect(verifyNotes([n1, { ...n2, body: 'Wants Manneguda' }])).toEqual({ ok: false, brokenAt: 2 });
    expect(verifyNotes([{ ...n1, body: 'Free after 7pm' }, n2]).brokenAt).toBe(1);
  });
});
