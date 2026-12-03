/**
 * Messages. Server only.
 *   - teacher to teacher: only when the two are connected;
 *   - school to teacher: only after the school invited that teacher from Find
 *     teachers (or the teacher wrote first); the teacher can always reply.
 * Neither side ever sees the other's phone or email here.
 */
import { db } from '../db';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import { authorCache } from './community';
import { areConnected } from './connections';
import type { PageStore } from './store';
import type { Message, NetworkStore, Party, Thread } from './types';
import { randomBytes } from 'crypto';

export const MESSAGE_MAX = 2000;

let seq = 0;
/** Ids sort in the order messages were sent, even within one millisecond, so a quick reply never shows above the message before it. */
function messageId(now: Date): string {
  seq = (seq + 1) % 1_000_000;
  return `msg_${now.getTime().toString(36).padStart(9, '0')}${seq.toString(36).padStart(4, '0')}${randomBytes(3).toString('hex')}`;
}
const para = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');

export const teacherParty = (id: string): Party => `t:${id}`;
export const schoolParty = (id: string): Party => `s:${id}`;
const idOf = (p: Party) => p.slice(2);

export function threadIdOf(a: Party, b: Party): string {
  const [x, y] = [a, b].sort();
  if (x.startsWith('s:') && y.startsWith('s:')) throw new ApiError(400, 'Schools cannot message each other here.');
  if (x.startsWith('s:')) return `st_${idOf(x)}_${idOf(y)}`;
  if (y.startsWith('s:')) return `st_${idOf(y)}_${idOf(x)}`;
  return `tt_${idOf(x)}_${idOf(y)}`;
}

function partiesOf(t: Thread): [Party, Party] {
  return t.school_id ? [teacherParty(t.teacher_id), schoolParty(t.school_id)] : [teacherParty(t.teacher_id), teacherParty(t.ref_id)];
}

async function mayWrite(net: NetworkStore, teachers: TeacherStore, from: Party, to: Party): Promise<void> {
  if (from === to) throw new ApiError(400, 'You cannot message yourself.');
  for (const p of [from, to]) {
    if (p.startsWith('t:')) {
      const t = await teachers.getTeacherById(idOf(p));
      if (!t) throw new ApiError(404, 'Teacher not found.');
      if (p === from && !t.email_verified_at) throw new ApiError(403, 'Confirm your email first. Open the link we sent you, or send a new one from your account.');
      if (await net.get('block', `block_${idOf(p)}`)) throw new ApiError(p === from ? 403 : 404, p === from ? 'Your account cannot send messages right now.' : 'Teacher not found.');
    } else {
      const s = db.getSchoolById(idOf(p));
      if (!s || s.status === 'suspended') throw new ApiError(404, 'School not found.');
    }
  }
  if (from.startsWith('t:') && to.startsWith('t:')) {
    if (!(await areConnected(net, idOf(from), idOf(to)))) throw new ApiError(403, 'Connect with this teacher first, then you can message them.');
    return;
  }
  const school = from.startsWith('s:') ? idOf(from) : idOf(to);
  const teacher = from.startsWith('t:') ? idOf(from) : idOf(to);
  const existing = await net.get('thread', threadIdOf(from, to));
  if (existing) return;
  if (from.startsWith('s:')) {
    const invited = (await net.list('talent_invite', { teacher_id: teacher })).some((i) => i.school_id === school);
    if (!invited) throw new ApiError(403, 'Invite this teacher from Find teachers first, then you can message them.');
    return;
  }
  // A teacher may write first to a school that has open jobs or a page.
  const hasJobs = db.getPublicJobs().some((j) => j.school_id === school);
  if (!hasJobs && !(await net.get('school_page', school))) throw new ApiError(403, 'This school is not taking messages.');
}

export async function sendMessage(
  net: NetworkStore, teachers: TeacherStore, from: Party, to: Party, textRaw: unknown, fromName = '', now = new Date(),
): Promise<Message> {
  const text = para(textRaw, MESSAGE_MAX);
  if (!text) throw new ApiError(400, 'Write a message first.');
  await mayWrite(net, teachers, from, to);
  const id = threadIdOf(from, to);
  const at = now.toISOString();
  const current = await net.get('thread', id);
  if (current) {
    const unread = { ...current.unread, [to]: (current.unread[to] ?? 0) + 1 };
    await net.update('thread', id, { last_text: text.slice(0, 160), last_at: at, last_from: from, unread });
  } else {
    const teacherSide = from.startsWith('t:') ? from : to;
    const other = teacherSide === from ? to : from;
    const thread: Thread = {
      kind: 'thread', id, teacher_id: idOf(teacherSide), ref_id: other.startsWith('t:') ? idOf(other) : '',
      ...(other.startsWith('s:') ? { school_id: idOf(other) } : {}),
      last_text: text.slice(0, 160), last_at: at, last_from: from, unread: { [to]: 1 }, created_at: at,
    };
    // Two teachers may start the same conversation at once: then one update wins, which is fine.
    if (!(await net.insert(thread))) await net.update('thread', id, { last_text: text.slice(0, 160), last_at: at, last_from: from });
  }
  const message: Message = { kind: 'message', id: messageId(now), ref_id: id, from, from_name: fromName.slice(0, 80), text, created_at: at };
  await net.insert(message);
  return message;
}

async function threadsOf(net: NetworkStore, me: Party): Promise<Thread[]> {
  let list: Thread[];
  if (me.startsWith('s:')) list = await net.list('thread', { school_id: idOf(me) }, 500);
  else list = [...(await net.list('thread', { teacher_id: idOf(me) }, 500)), ...(await net.list('thread', { ref_id: idOf(me) }, 500))];
  const seen = new Set<string>();
  return list.filter((t) => !seen.has(t.id) && seen.add(t.id)).sort((a, b) => b.last_at.localeCompare(a.last_at));
}

export interface ThreadCard {
  id: string;
  with: { name: string; handle: string | null; photo: string; school_id: string | null; party: Party };
  last_text: string;
  last_at: string;
  mine_last: boolean;
  unread: number;
}

export async function inbox(net: NetworkStore, teachers: TeacherStore, pages: PageStore, me: Party): Promise<ThreadCard[]> {
  const author = authorCache(teachers, pages);
  const cards: ThreadCard[] = [];
  for (const t of await threadsOf(net, me)) {
    const other = partiesOf(t).find((p) => p !== me)!;
    let who: ThreadCard['with'];
    if (other.startsWith('s:')) {
      const s = db.getSchoolById(idOf(other));
      who = { name: s?.name ?? 'A school', handle: null, photo: s?.logo_url ?? '', school_id: idOf(other), party: other };
    } else {
      const a = await author(idOf(other));
      who = { name: a.name, handle: a.handle, photo: a.photo, school_id: null, party: other };
    }
    cards.push({ id: t.id, with: who, last_text: t.last_text, last_at: t.last_at, mine_last: t.last_from === me, unread: t.unread[me] ?? 0 });
  }
  return cards;
}

export async function unreadMessages(net: NetworkStore, me: Party): Promise<number> {
  return (await threadsOf(net, me)).reduce((n, t) => n + (t.unread[me] ?? 0), 0);
}

/** One conversation, oldest first; marks it read for me. */
export async function openThread(net: NetworkStore, me: Party, threadId: unknown) {
  const t = typeof threadId === 'string' ? await net.get('thread', threadId) : null;
  if (!t || !partiesOf(t).includes(me)) throw new ApiError(404, 'Conversation not found.');
  if ((t.unread[me] ?? 0) > 0) await net.update('thread', t.id, { unread: { ...t.unread, [me]: 0 } });
  const messages = (await net.list('message', { ref_id: t.id }, 500)).reverse();
  return {
    id: t.id,
    other: partiesOf(t).find((p) => p !== me)!,
    messages: messages.map((m) => ({ id: m.id, mine: m.from === me, from_name: m.from_name, text: m.text, created_at: m.created_at })),
  };
}
