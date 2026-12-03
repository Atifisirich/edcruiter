/**
 * Teachers connecting with each other, and teachers finding each other.
 * Server only.
 *
 * A teacher asks; the other accepts or ignores. Only connected teachers can
 * message each other. Teachers find only pages their owner made public:
 * a page shown to schools only stays out of teacher search.
 */
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import { authorCache } from './community';
import { notify } from './notifications';
import type { PageStore } from './store';
import type { Connection, NetworkStore } from './types';

export type ConnectionState = 'none' | 'sent' | 'received' | 'connected' | 'self';

export const connectionId = (a: string, b: string) => (a < b ? `conn_${a}_${b}` : `conn_${b}_${a}`);
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const MAX_PENDING_SENT = 100;

export function stateOf(c: Connection | null, me: string, other: string): ConnectionState {
  if (me === other) return 'self';
  if (!c) return 'none';
  if (c.status === 'accepted') return 'connected';
  return c.teacher_id === me ? 'sent' : 'received';
}

export async function connectionState(net: NetworkStore, me: string, other: string): Promise<ConnectionState> {
  if (me === other) return 'self';
  return stateOf(await net.get('connection', connectionId(me, other)), me, other);
}

export async function areConnected(net: NetworkStore, a: string, b: string): Promise<boolean> {
  return (await connectionState(net, a, b)) === 'connected';
}

async function otherByHandle(net: NetworkStore, pages: PageStore, me: Teacher, handle: unknown) {
  const page = typeof handle === 'string' ? await pages.byHandle(handle.toLowerCase()) : null;
  if (!page || page.visibility === 'hidden' || (await net.get('block', `block_${page.teacher_id}`))) throw new ApiError(404, 'Teacher not found.');
  if (page.teacher_id === me.id) throw new ApiError(400, 'That is your own page.');
  return page;
}

/** Ask to connect. When they already asked you, this accepts instead. */
export async function connect(net: NetworkStore, pages: PageStore, me: Teacher, handle: unknown, now = new Date()): Promise<ConnectionState> {
  if (!me.email_verified_at) throw new ApiError(403, 'Confirm your email first. Open the link we sent you, or send a new one from your account.');
  if (await net.get('block', `block_${me.id}`)) throw new ApiError(403, 'Your account cannot connect with teachers right now.');
  const page = await otherByHandle(net, pages, me, handle);
  const id = connectionId(me.id, page.teacher_id);
  const current = await net.get('connection', id);
  const myPage = await pages.byTeacher(me.id);
  const myLink = myPage && myPage.visibility !== 'hidden' ? `/t/${myPage.handle}` : '/people?tab=requests';
  if (current) {
    const state = stateOf(current, me.id, page.teacher_id);
    if (state !== 'received') return state;
    await net.update('connection', id, { status: 'accepted', accepted_at: now.toISOString() });
    await notify(net, page.teacher_id, 'connection_accepted', `${me.name} accepted your request to connect.`, myLink, now);
    return 'connected';
  }
  const sent = (await net.list('connection', { teacher_id: me.id })).filter((c) => c.status === 'pending').length;
  if (sent >= MAX_PENDING_SENT) throw new ApiError(400, 'You have many requests waiting. Wait for some answers first.');
  await net.insert({ kind: 'connection', id, teacher_id: me.id, ref_id: page.teacher_id, status: 'pending', accepted_at: null, created_at: now.toISOString() });
  await notify(net, page.teacher_id, 'connection_request', `${me.name} wants to connect with you.`, '/people?tab=requests', now);
  return 'sent';
}

/** Accept or ignore a request, take back your own request, or remove a connection. */
export async function respond(net: NetworkStore, me: Teacher, otherId: unknown, accept: boolean, now = new Date()): Promise<ConnectionState> {
  if (typeof otherId !== 'string') throw new ApiError(400, 'Which teacher?');
  const id = connectionId(me.id, otherId);
  const current = await net.get('connection', id);
  if (!current) return 'none';
  if (accept) {
    if (stateOf(current, me.id, otherId) !== 'received') throw new ApiError(400, 'There is no request to accept.');
    await net.update('connection', id, { status: 'accepted', accepted_at: now.toISOString() });
    await notify(net, otherId, 'connection_accepted', `${me.name} accepted your request to connect.`, '/people?tab=connections', now);
    return 'connected';
  }
  await net.remove(id);
  return 'none';
}

export interface PersonCard {
  teacher_id: string;
  name: string;
  handle: string | null;
  photo: string;
  headline: string;
  location?: string;
  subjects?: string[];
  state: ConnectionState;
  since?: string;
}

/** My connections, requests waiting for me, and requests I sent. */
export async function myNetwork(net: NetworkStore, teachers: TeacherStore, pages: PageStore, me: string) {
  const all = [...(await net.list('connection', { teacher_id: me })), ...(await net.list('connection', { ref_id: me }))];
  const author = authorCache(teachers, pages);
  const card = async (c: Connection): Promise<PersonCard> => {
    const other = c.teacher_id === me ? c.ref_id : c.teacher_id;
    const a = await author(other);
    return { teacher_id: other, name: a.name, handle: a.handle, photo: a.photo, headline: a.headline, state: stateOf(c, me, other), since: c.accepted_at ?? c.created_at };
  };
  const cards = await Promise.all(all.map(card));
  return {
    connections: cards.filter((c) => c.state === 'connected').sort((a, b) => a.name.localeCompare(b.name)),
    received: cards.filter((c) => c.state === 'received'),
    sent: cards.filter((c) => c.state === 'sent'),
  };
}

export async function connectionCount(net: NetworkStore, teacherId: string): Promise<number> {
  const all = [...(await net.list('connection', { teacher_id: teacherId })), ...(await net.list('connection', { ref_id: teacherId }))];
  return all.filter((c) => c.status === 'accepted').length;
}

const MAX_RESULTS = 50;

/** Teachers finding teachers: public pages only. */
export async function searchPeople(
  net: NetworkStore, teachers: TeacherStore, pages: PageStore, me: string, query: { q?: unknown; subject?: unknown; city?: unknown },
): Promise<PersonCard[]> {
  const q = line(query.q, 80).toLowerCase();
  const subject = line(query.subject, 60).toLowerCase();
  const city = line(query.city, 60).toLowerCase();
  const blocked = new Set((await net.list('block')).map((b) => b.teacher_id));
  const mine = new Map<string, Connection>();
  for (const c of [...(await net.list('connection', { teacher_id: me })), ...(await net.list('connection', { ref_id: me }))]) {
    mine.set(c.teacher_id === me ? c.ref_id : c.teacher_id, c);
  }
  const out: PersonCard[] = [];
  for (const page of await pages.list({ visibility: ['public'] })) {
    if (page.teacher_id === me || blocked.has(page.teacher_id)) continue;
    const [teacher, profile] = await Promise.all([teachers.getTeacherById(page.teacher_id), teachers.getProfile(page.teacher_id)]);
    if (!teacher) continue;
    const subjects = profile?.subjects ?? [];
    const location = profile?.location ?? '';
    if (subject && !subjects.some((s) => s.toLowerCase().includes(subject))) continue;
    if (city && !location.toLowerCase().includes(city)) continue;
    if (q) {
      const hay = [teacher.name, page.headline, ...page.skills, ...subjects, ...page.experience.map((j) => `${j.school} ${j.role}`)].join(' ').toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) continue;
    }
    out.push({
      teacher_id: page.teacher_id, name: teacher.name, handle: page.handle, photo: page.photo, headline: page.headline,
      location, subjects, state: stateOf(mine.get(page.teacher_id) ?? null, me, page.teacher_id),
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

/** Teachers you may know: same subject or city, not yet connected. */
export async function suggestions(net: NetworkStore, teachers: TeacherStore, pages: PageStore, me: string): Promise<PersonCard[]> {
  const profile = await teachers.getProfile(me);
  const people = await searchPeople(net, teachers, pages, me, {});
  const subjects = new Set((profile?.subjects ?? []).map((s) => s.toLowerCase()));
  const city = (profile?.location ?? '').split(',')[0].trim().toLowerCase();
  const score = (p: PersonCard) =>
    (p.subjects ?? []).filter((s) => subjects.has(s.toLowerCase())).length * 2 + (city && (p.location ?? '').toLowerCase().includes(city) ? 1 : 0);
  return people.filter((p) => p.state === 'none').sort((a, b) => score(b) - score(a)).slice(0, 8);
}
