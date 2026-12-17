/**
 * Fair day: who is online, each school's desk and its queue, chat between a
 * school and the teachers who applied to it, and reports of bad behaviour.
 * Who is online is kept in memory: one copy of the app runs, and losing it on
 * a restart only means people show as away until their page checks in again.
 * Server only.
 */
import { randomUUID } from 'crypto';
import { db } from '../db';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import { liveNow, text } from './rules';
import { registrationOf } from './service';
import type { Booth, ChatMessage, Fair, FairStore, QueueEntry, Report } from './types';

const bad = (message: string) => new ApiError(400, message);
const missing = (what: string) => new ApiError(404, `${what} not found.`);

// ---------------------------------------------------------------- who is online

const ONLINE_MS = 60_000;
const g = globalThis as unknown as { __fairPresence?: Map<string, number> };
const presence = (g.__fairPresence ??= new Map());

export function touch(fairId: string, who: 'school' | 'teacher', id: string, now: Date = new Date()): void {
  presence.set(`${fairId}|${who}|${id}`, now.getTime());
  if (presence.size > 50_000) {
    for (const [k, t] of presence) if (now.getTime() - t > ONLINE_MS) presence.delete(k);
  }
}

const isOnline = (fairId: string, who: 'school' | 'teacher', id: string, now: Date) => now.getTime() - (presence.get(`${fairId}|${who}|${id}`) ?? 0) < ONLINE_MS;

function onlineCount(fairId: string, who: 'school' | 'teacher', now: Date): number {
  let n = 0;
  for (const [k, t] of presence) if (k.startsWith(`${fairId}|${who}|`) && now.getTime() - t < ONLINE_MS) n++;
  return n;
}

// ---------------------------------------------------------------- the desk

async function paidBooth(store: FairStore, fair: Fair, schoolId: string): Promise<Booth> {
  const booth = await store.get('booth', `booth_${fair.slug}_${schoolId}`);
  if (!booth || booth.payment !== 'paid') throw bad('Pay for your booth first.');
  return booth;
}

export async function setDesk(store: FairStore, fair: Fair, schoolId: string, open: boolean, now: Date = new Date()): Promise<void> {
  const booth = await paidBooth(store, fair, schoolId);
  if (open && !liveNow(fair, now)) throw bad('The desk opens on the days of the fair.');
  if (open && !booth.room_links.length) throw bad('Add an interview room link to your booth page first.');
  await store.update('booth', booth.id, { desk_open: open });
}

const queueOf = async (store: FairStore, fair: Fair, boothId: string, schoolId: string) =>
  (await store.list('queue', { fair_id: fair.id, school_id: schoolId })).filter((q) => q.booth_id === boothId);

const waitingFirst = (a: QueueEntry, b: QueueEntry) => a.joined_at.localeCompare(b.joined_at);

/** Calls the next teacher in the queue into a room. Whoever was in that room is marked done. */
export async function callNext(store: FairStore, fair: Fair, schoolId: string, roomRaw: unknown, now: Date = new Date()): Promise<QueueEntry | null> {
  const booth = await paidBooth(store, fair, schoolId);
  const room = Math.round(Number(roomRaw) || 0);
  if (room < 0 || room >= booth.room_links.length) throw bad('Choose one of your interview rooms.');
  const queue = await queueOf(store, fair, booth.id, schoolId);
  for (const q of queue.filter((q) => q.status === 'called' && q.room === room)) {
    await store.update('queue', q.id, { status: 'done' });
    await markInterviewed(store, booth.id, q.teacher_id, now);
  }
  const next = queue.filter((q) => q.status === 'waiting').sort(waitingFirst)[0];
  if (!next) return null;
  return store.update('queue', next.id, { status: 'called', called_at: now.toISOString(), room });
}

/** A teacher the school has spoken to counts as interviewed for every vacancy they applied to at that booth. */
async function markInterviewed(store: FairStore, boothId: string, teacherId: string, now: Date): Promise<void> {
  const apps = (await store.list('application', { teacher_id: teacherId })).filter((a) => a.booth_id === boothId && !a.interviewed_at);
  for (const a of apps) await store.update('application', a.id, { interviewed_at: now.toISOString() });
}

export async function finishQueueEntry(store: FairStore, schoolId: string, entryId: unknown, now: Date = new Date()): Promise<void> {
  const entry = typeof entryId === 'string' ? await store.get('queue', entryId) : null;
  if (!entry || entry.school_id !== schoolId) throw missing('Teacher');
  await store.update('queue', entry.id, { status: 'done' });
  await markInterviewed(store, entry.booth_id, entry.teacher_id, now);
}

async function appliedTo(store: FairStore, fair: Fair, teacherId: string, boothId: string): Promise<boolean> {
  return (await store.list('application', { fair_id: fair.id, teacher_id: teacherId })).some((a) => a.booth_id === boothId);
}

export async function joinQueue(store: FairStore, fair: Fair, teacherId: string, boothId: unknown, now: Date = new Date()): Promise<void> {
  await registrationOf(store, fair, teacherId);
  if (!liveNow(fair, now)) throw bad('Desks open on the days of the fair.');
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id || booth.payment !== 'paid' || booth.hidden) throw missing('School');
  if (!booth.desk_open) throw bad('This school is not at its desk right now.');
  if (!(await appliedTo(store, fair, teacherId, booth.id))) throw bad('Apply to a vacancy at this school first.');
  const id = `q_${booth.id}_${teacherId}`;
  // Tickets run 1, 2, 3 ... through the day at this desk.
  const ticket = (await store.list('queue', { fair_id: fair.id, school_id: booth.school_id })).filter((q) => q.booth_id === booth.id).reduce((m, q) => Math.max(m, q.ticket ?? 0), 0) + 1;
  const entry: QueueEntry = {
    kind: 'queue', id, fair_id: fair.id, booth_id: booth.id, school_id: booth.school_id, teacher_id: teacherId,
    status: 'waiting', joined_at: now.toISOString(), called_at: null, room: 0, ticket,
  };
  if (await store.insert(entry)) return;
  const current = (await store.get('queue', id))!;
  if (current.status === 'waiting' || current.status === 'called') throw bad('You are already in this queue.');
  await store.update('queue', id, { status: 'waiting', joined_at: now.toISOString(), called_at: null, ticket });
}

export async function leaveQueue(store: FairStore, teacherId: string, boothId: unknown): Promise<void> {
  const entry = typeof boothId === 'string' ? await store.get('queue', `q_${boothId}_${teacherId}`) : null;
  if (entry && (entry.status === 'waiting' || entry.status === 'called')) await store.update('queue', entry.id, { status: 'left' });
}

// ---------------------------------------------------------------- chat

const MAX_MESSAGES = 200;

export async function sendMessage(
  store: FairStore, fair: Fair, from: 'school' | 'teacher', schoolOrTeacher: string, boothId: unknown, teacherIdRaw: unknown, textRaw: unknown,
  now: Date = new Date(),
): Promise<ChatMessage> {
  const body = text(textRaw, 500);
  if (!body) throw bad('Write a message.');
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id || booth.payment !== 'paid') throw missing('School');
  let teacherId: string;
  if (from === 'teacher') {
    teacherId = schoolOrTeacher;
    await registrationOf(store, fair, teacherId);
    if (booth.hidden) throw missing('School');
  } else {
    if (booth.school_id !== schoolOrTeacher) throw missing('School');
    teacherId = typeof teacherIdRaw === 'string' ? teacherIdRaw : '';
  }
  // Chat is only between a school and teachers who applied to it.
  if (!teacherId || !(await appliedTo(store, fair, teacherId, booth.id))) throw bad('You can only message about an application.');
  const earlier = (await store.list('message', { fair_id: fair.id, teacher_id: teacherId })).filter((m) => m.booth_id === booth.id);
  if (earlier.length >= MAX_MESSAGES) throw bad('This conversation is full. Continue in the interview.');
  const message: ChatMessage = {
    kind: 'message', id: `msg_${now.getTime()}_${randomUUID().slice(0, 8)}`, fair_id: fair.id, booth_id: booth.id, school_id: booth.school_id,
    teacher_id: teacherId, from, text: body, at: now.toISOString(),
  };
  await store.insert(message);
  return message;
}

// ---------------------------------------------------------------- reports

export async function reportSchool(store: FairStore, fair: Fair, teacherId: string, boothId: unknown, reasonRaw: unknown, now: Date = new Date()): Promise<void> {
  await registrationOf(store, fair, teacherId);
  const booth = typeof boothId === 'string' ? await store.get('booth', boothId) : null;
  if (!booth || booth.fair_id !== fair.id) throw missing('School');
  await addReport(store, fair, 'teacher', booth.school_id, teacherId, reasonRaw, now);
}

export async function reportTeacher(store: FairStore, fair: Fair, schoolId: string, applicationId: unknown, reasonRaw: unknown, now: Date = new Date()): Promise<void> {
  const application = typeof applicationId === 'string' ? await store.get('application', applicationId) : null;
  if (!application || application.school_id !== schoolId || application.fair_id !== fair.id) throw missing('Applicant');
  await addReport(store, fair, 'school', schoolId, application.teacher_id, reasonRaw, now);
}

async function addReport(store: FairStore, fair: Fair, by: Report['by'], schoolId: string, teacherId: string, reasonRaw: unknown, now: Date) {
  const reason = text(reasonRaw, 1000);
  if (reason.length < 5) throw bad('Say what happened.');
  await store.insert({ kind: 'report', id: `rep_${now.getTime()}_${randomUUID().slice(0, 8)}`, fair_id: fair.id, school_id: schoolId, teacher_id: teacherId, by, reason, status: 'open', at: now.toISOString() });
}

// ---------------------------------------------------------------- what each side sees

/** A school's live desk: the queue with names (they all applied to it) and its conversations. */
export async function schoolLive(store: FairStore, teachers: TeacherStore, fair: Fair, schoolId: string, now: Date = new Date()) {
  const booth = await paidBooth(store, fair, schoolId);
  touch(fair.id, 'school', booth.id, now);
  const [queue, messages, applications, registrations, bookings] = await Promise.all([
    queueOf(store, fair, booth.id, schoolId),
    store.list('message', { fair_id: fair.id, school_id: schoolId }),
    store.list('application', { fair_id: fair.id, school_id: schoolId }),
    store.list('registration', { fair_id: fair.id }),
    store.list('booking', { fair_id: fair.id, school_id: schoolId }),
  ]);
  const here = new Set(registrations.filter((r) => r.checked_in_at).map((r) => r.teacher_id));
  const names = new Map<string, string>();
  const nameOf = async (id: string) => {
    if (!names.has(id)) names.set(id, (await teachers.getTeacherById(id))?.name ?? 'Deleted account');
    return names.get(id)!;
  };
  const active = queue.filter((q) => q.status === 'waiting' || q.status === 'called').sort(waitingFirst);
  const threads = new Map<string, ChatMessage[]>();
  for (const m of messages.sort((a, b) => a.at.localeCompare(b.at))) threads.set(m.teacher_id, [...(threads.get(m.teacher_id) ?? []), m]);
  const applicantIds = [...new Set(applications.map((a) => a.teacher_id))];
  return {
    live: liveNow(fair, now),
    desk_open: booth.desk_open,
    rooms: booth.room_links.length,
    queue: await Promise.all(active.map(async (q) => ({
      id: q.id, teacher_id: q.teacher_id, name: await nameOf(q.teacher_id), status: q.status, room: q.room, joined_at: q.joined_at,
      ticket: q.ticket ?? null, checked_in: here.has(q.teacher_id),
      online: isOnline(fair.id, 'teacher', q.teacher_id, now),
    }))),
    // The booked interview times for this school, so the desk knows who to expect.
    schedule: await Promise.all(bookings.sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map(async (b) => ({
      id: b.id, teacher_id: b.teacher_id, name: await nameOf(b.teacher_id), starts_at: b.starts_at, minutes: b.minutes, room: b.room,
      checked_in: here.has(b.teacher_id),
    }))),
    conversations: await Promise.all(applicantIds.map(async (id) => ({
      teacher_id: id, name: await nameOf(id), online: isOnline(fair.id, 'teacher', id, now),
      messages: (threads.get(id) ?? []).slice(-50).map((m) => ({ from: m.from, text: m.text, at: m.at })),
    }))),
  };
}

/** A teacher's side of fair day: their queues and conversations. */
export async function teacherLive(store: FairStore, fair: Fair, teacherId: string, now: Date = new Date()) {
  touch(fair.id, 'teacher', teacherId, now);
  const [booths, entries, messages] = await Promise.all([
    store.list('booth', { fair_id: fair.id }),
    store.list('queue', { fair_id: fair.id, teacher_id: teacherId }),
    store.list('message', { fair_id: fair.id, teacher_id: teacherId }),
  ]);
  const allQueues = await store.list('queue', { fair_id: fair.id });
  return {
    desks: booths
      .filter((b) => b.payment === 'paid' && !b.hidden)
      .map((b) => ({
        booth_id: b.id,
        desk_open: b.desk_open,
        online: isOnline(fair.id, 'school', b.id, now),
        waiting: allQueues.filter((q) => q.booth_id === b.id && q.status === 'waiting').length,
      })),
    queues: entries
      .filter((q) => q.status === 'waiting' || q.status === 'called')
      .map((q) => {
        const booth = booths.find((b) => b.id === q.booth_id);
        const ahead = allQueues.filter((x) => x.booth_id === q.booth_id && x.status === 'waiting' && x.joined_at < q.joined_at).length;
        return {
          booth_id: q.booth_id, status: q.status, ahead, ticket: q.ticket ?? null,
          // The room link only once it is their turn.
          room_link: q.status === 'called' ? booth?.room_links[q.room] ?? '' : '',
        };
      }),
    messages: messages.sort((a, b) => a.at.localeCompare(b.at)).slice(-200).map((m) => ({ booth_id: m.booth_id, from: m.from, text: m.text, at: m.at })),
  };
}

/** The owner's view of fair day. */
export async function ownerLive(store: FairStore, teachers: TeacherStore | null, fair: Fair, now: Date = new Date()) {
  const [booths, queues, reports, registrations] = await Promise.all([
    store.list('booth', { fair_id: fair.id }),
    store.list('queue', { fair_id: fair.id }),
    store.list('report', { fair_id: fair.id }),
    store.list('registration', { fair_id: fair.id }),
  ]);
  const paid = booths.filter((b) => b.payment === 'paid' && !b.hidden);
  const name = async (id: string) => (await teachers?.getTeacherById(id))?.name ?? 'Deleted account';
  return {
    live: liveNow(fair, now),
    teachers_online: onlineCount(fair.id, 'teacher', now),
    schools_online: paid.filter((b) => isOnline(fair.id, 'school', b.id, now)).length,
    desks: paid
      .map((b) => ({
        school_name: db.getSchoolById(b.school_id)?.name ?? '', desk_open: b.desk_open, online: isOnline(fair.id, 'school', b.id, now),
        waiting: queues.filter((q) => q.booth_id === b.id && q.status === 'waiting').length,
        in_rooms: queues.filter((q) => q.booth_id === b.id && q.status === 'called').length,
      }))
      .sort((a, b) => b.waiting - a.waiting),
    blocked: registrations.filter((r) => r.blocked).length,
    reports: await Promise.all(reports.sort((a, b) => b.at.localeCompare(a.at)).map(async (r) => ({
      id: r.id, by: r.by, reason: r.reason, status: r.status, at: r.at,
      school_name: db.getSchoolById(r.school_id)?.name ?? '', teacher_id: r.teacher_id, teacher_name: await name(r.teacher_id),
      teacher_blocked: registrations.some((x) => x.teacher_id === r.teacher_id && x.blocked),
      booth_id: `booth_${fair.slug}_${r.school_id}`,
    }))),
  };
}

export async function closeReport(store: FairStore, fair: Fair, reportId: unknown): Promise<void> {
  const report = typeof reportId === 'string' ? await store.get('report', reportId) : null;
  if (!report || report.fair_id !== fair.id) throw missing('Report');
  await store.update('report', report.id, { status: 'closed' });
}

/** Takes a teacher out of the fair, or lets them back in. Their queue places go. */
export async function blockTeacher(store: FairStore, fair: Fair, teacherId: unknown, blocked: boolean): Promise<void> {
  const reg = typeof teacherId === 'string' ? await store.get('registration', `reg_${fair.slug}_${teacherId}`) : null;
  if (!reg) throw missing('Teacher');
  await store.update('registration', reg.id, { blocked });
  if (blocked) {
    for (const q of await store.list('queue', { fair_id: fair.id, teacher_id: reg.teacher_id })) {
      if (q.status === 'waiting' || q.status === 'called') await store.update('queue', q.id, { status: 'left' });
    }
  }
}
