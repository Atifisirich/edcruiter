/**
 * Moderation of the teacher network, for the super admin. Server only.
 *   - reports: read what was reported, hide it or dismiss the report;
 *   - blocks: stop a teacher posting, commenting, endorsing and recommending;
 *   - school invite limits (see talent.ts).
 */
import { db } from '../db';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import type { PageStore } from './store';
import type { NetworkStore } from './types';
import { DEFAULT_INVITES_PER_MONTH, monthOf } from './talent';

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What was reported, so the super admin can judge without hunting for it. */
async function reportedText(net: NetworkStore, pages: PageStore, target: string, id: string): Promise<{ text: string; hidden: boolean } | null> {
  if (target === 'page') {
    const page = await pages.byHandle(id);
    return page ? { text: `Profile page /t/${page.handle}: ${page.headline}`, hidden: page.visibility === 'hidden' } : null;
  }
  if (target === 'post' || target === 'comment') {
    const item = await net.get(target, id);
    return item ? { text: item.text, hidden: item.hidden } : null;
  }
  if (target === 'recommendation') {
    const rec = await net.get('recommendation', id);
    return rec ? { text: rec.text, hidden: rec.status === 'hidden' } : null;
  }
  return null;
}

export async function moderationView(net: NetworkStore, teachers: TeacherStore, pages: PageStore, now = new Date()) {
  const name = async (id: string) => (id ? (await teachers.getTeacherById(id))?.name ?? 'Deleted account' : '');
  const reports = await net.list('report', {}, 300);
  const blocks = await net.list('block');
  const quotas = new Map((await net.list('school_quota')).map((q) => [q.school_id, q.invites_per_month]));
  const month = monthOf(now);
  const invites = (await net.list('talent_invite', {}, 10_000)).filter((i) => i.month === month);
  return {
    reports: await Promise.all(reports.map(async (r) => ({
      id: r.id, target: r.target, ref_id: r.ref_id, reason: r.reason, status: r.status, closed_note: r.closed_note, created_at: r.created_at,
      reporter: r.teacher_id ? await name(r.teacher_id) : `Staff of ${db.getSchoolById(r.school_id)?.name ?? 'a school'}`,
      about: await name(r.about_teacher), about_teacher: r.about_teacher,
      content: await reportedText(net, pages, r.target, r.ref_id),
    }))),
    blocks: await Promise.all(blocks.map(async (b) => ({ teacher_id: b.teacher_id, name: await name(b.teacher_id), reason: b.reason, created_at: b.created_at }))),
    schools: db.getSchools().map((s) => ({
      id: s.id, name: s.name,
      invites_per_month: quotas.get(s.id) ?? DEFAULT_INVITES_PER_MONTH,
      used: invites.filter((i) => i.school_id === s.id).length,
    })),
    counts: {
      posts: await net.count('post'), comments: await net.count('comment'), follows: await net.count('follow'),
      school_pages: await net.count('school_page'), recommendations: await net.count('recommendation'), enrolments: await net.count('enrolment'),
    },
  };
}

/** Closes a report. `hide` also takes the content down. */
export async function closeReport(net: NetworkStore, pages: PageStore, id: unknown, hide: boolean, noteRaw: unknown) {
  const rep = typeof id === 'string' ? await net.get('report', id) : null;
  if (!rep) throw new ApiError(404, 'Report not found.');
  if (hide) await setHidden(net, pages, rep.target, rep.ref_id, true);
  // Every open report about the same thing is answered at once.
  for (const r of await net.list('report', { ref_id: rep.ref_id })) {
    if (r.status === 'open') await net.update('report', r.id, { status: 'closed', closed_note: line(noteRaw, 300) || (hide ? 'Hidden' : 'No action') });
  }
}

export async function setHidden(net: NetworkStore, pages: PageStore, target: unknown, id: unknown, hidden: boolean) {
  if (typeof id !== 'string') throw new ApiError(400, 'Which item?');
  if (target === 'post' || target === 'comment') {
    if (!(await net.update(target, id, { hidden }))) throw new ApiError(404, 'Not found.');
  } else if (target === 'recommendation') {
    if (!(await net.update('recommendation', id, { status: hidden ? 'hidden' : 'pending' }))) throw new ApiError(404, 'Not found.');
  } else if (target === 'page') {
    const page = await pages.byHandle(id);
    if (!page) throw new ApiError(404, 'Not found.');
    // Hiding a page makes it private; the teacher can choose to show it again
    // once fixed, and a block stops them using the network meanwhile.
    if (hidden) await pages.save({ ...page, visibility: 'hidden', updated_at: new Date().toISOString() });
  } else {
    throw new ApiError(400, 'Unknown item.');
  }
}

export async function setBlock(net: NetworkStore, teachers: TeacherStore, teacherId: unknown, on: boolean, reasonRaw: unknown, now = new Date()) {
  if (typeof teacherId !== 'string' || !(await teachers.getTeacherById(teacherId))) throw new ApiError(404, 'Teacher not found.');
  const id = `block_${teacherId}`;
  if (on) await net.insert({ kind: 'block', id, teacher_id: teacherId, reason: line(reasonRaw, 300), created_at: now.toISOString() });
  else await net.remove(id);
}
