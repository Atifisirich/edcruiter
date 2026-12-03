/**
 * Phase 2: schools searching teacher profiles all year and inviting them.
 * Server only.
 *
 * Only pages the teacher made visible ('public' or 'schools') are searched.
 * A school never gets a teacher's email or phone: it sends an invitation, and
 * the teacher decides whether to apply. Each school may invite a set number of
 * teachers a month (25 unless the super admin sets another number).
 */
import { db } from '../db';
import { emailIsConfigured, sendEmail } from '../emailClient';
import { escapeHtml } from '../fairs/invites';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import { notify } from './notifications';
import type { PageStore } from './store';
import type { NetworkStore, SchoolQuota, TalentInvite } from './types';

export const DEFAULT_INVITES_PER_MONTH = 25;
const MAX_RESULTS = 60;

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const has = (list: string[], q: string) => !q || list.some((x) => x.toLowerCase().includes(q));
export const monthOf = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 7);

export interface TalentQuery {
  q?: unknown;
  subject?: unknown;
  city?: unknown;
  grade?: unknown;
  board?: unknown;
  open_to_work?: unknown;
}

export async function quotaOf(net: NetworkStore, schoolId: string, now = new Date()) {
  const quota = await net.get('school_quota', `quota_${schoolId}`);
  const limit = quota?.invites_per_month ?? DEFAULT_INVITES_PER_MONTH;
  const month = monthOf(now);
  const used = (await net.list('talent_invite', { school_id: schoolId })).filter((i) => i.month === month).length;
  return { limit, used, left: Math.max(0, limit - used), month };
}

export async function setQuota(net: NetworkStore, schoolId: unknown, perMonth: unknown, now = new Date()): Promise<SchoolQuota> {
  if (typeof schoolId !== 'string' || !db.getSchoolById(schoolId)) throw new ApiError(404, 'School not found.');
  const n = Math.round(Number(perMonth));
  if (!Number.isFinite(n) || n < 0 || n > 10_000) throw new ApiError(400, 'Invites a month must be a number from 0 to 10,000.');
  const id = `quota_${schoolId}`;
  const current = await net.get('school_quota', id);
  const next: SchoolQuota = { kind: 'school_quota', id, school_id: schoolId, invites_per_month: n, created_at: current?.created_at ?? now.toISOString(), updated_at: now.toISOString() };
  if (current) await net.update('school_quota', id, next);
  else await net.insert(next);
  return next;
}

export async function searchTalent(pages: PageStore, teachers: TeacherStore, net: NetworkStore, schoolId: string, query: TalentQuery, now = new Date()) {
  const q = line(query.q, 80).toLowerCase();
  const subject = line(query.subject, 60).toLowerCase();
  const city = line(query.city, 60).toLowerCase();
  const grade = line(query.grade, 30).toLowerCase();
  const board = line(query.board, 40).toLowerCase();
  const openOnly = query.open_to_work === true || query.open_to_work === 'true';

  const visible = await pages.list({ visibility: ['public', 'schools'], ...(openOnly ? { open_to_work: true } : {}) });
  const invited = new Set((await net.list('talent_invite', { school_id: schoolId })).map((i) => i.teacher_id));
  const blocked = new Set((await net.list('block')).map((b) => b.teacher_id));
  const out = [];
  for (const page of visible) {
    if (blocked.has(page.teacher_id)) continue;
    // A teacher who never filled the profile form is still findable by name and page.
    const profile = (await teachers.getProfile(page.teacher_id)) ?? { subjects: [], grades: [], boards: [], location: '', about: '', qualification: '', experience_band: '' };
    if (!has(profile.subjects, subject) || !has(profile.grades, grade) || !has(profile.boards, board)) continue;
    if (city && !profile.location.toLowerCase().includes(city)) continue;
    const teacher = await teachers.getTeacherById(page.teacher_id);
    if (!teacher) continue;
    if (q) {
      const hay = [teacher.name, page.headline, profile.about, ...page.skills, ...page.experience.map((j) => `${j.school} ${j.role}`)].join(' ').toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) continue;
    }
    out.push({
      handle: page.handle,
      name: teacher.name,
      headline: page.headline,
      photo: page.photo,
      open_to_work: page.open_to_work,
      location: profile.location,
      subjects: profile.subjects,
      grades: profile.grades,
      boards: profile.boards,
      qualification: profile.qualification,
      experience_band: profile.experience_band,
      invited: invited.has(page.teacher_id),
    });
    if (out.length >= MAX_RESULTS) break;
  }
  // Teachers looking for work first.
  out.sort((a, b) => Number(b.open_to_work) - Number(a.open_to_work));
  return { teachers: out, quota: await quotaOf(net, schoolId, now) };
}

export async function inviteTalent(
  pages: PageStore, teachers: TeacherStore, net: NetworkStore, schoolId: string,
  handle: unknown, vacancyId: unknown, messageRaw: unknown, appUrl: string, now = new Date(),
): Promise<TalentInvite> {
  const school = db.getSchoolById(schoolId);
  if (!school) throw new ApiError(404, 'School not found.');
  const page = typeof handle === 'string' ? await pages.byHandle(handle.toLowerCase()) : null;
  if (!page || page.visibility === 'hidden' || (await net.get('block', `block_${page.teacher_id}`))) throw new ApiError(404, 'Teacher not found.');
  const teacher = await teachers.getTeacherById(page.teacher_id);
  if (!teacher) throw new ApiError(404, 'Teacher not found.');

  let vacancy: { id: string; title: string } | null = null;
  if (typeof vacancyId === 'string' && vacancyId) {
    const job = db.getPublicJobs().find((j) => j.id === vacancyId && j.school_id === schoolId);
    if (!job) throw new ApiError(400, 'Choose one of your open vacancies.');
    vacancy = { id: job.id, title: job.title };
  }
  const quota = await quotaOf(net, schoolId, now);
  if (quota.left <= 0) throw new ApiError(400, `You have used all ${quota.limit} invitations for this month.`);

  const invite: TalentInvite = {
    kind: 'talent_invite',
    id: `tinv_${schoolId}_${teacher.id}_${quota.month}`,
    school_id: schoolId,
    teacher_id: teacher.id,
    ref_id: vacancy?.id ?? '',
    vacancy_title: vacancy?.title ?? '',
    message: line(messageRaw, 500),
    month: quota.month,
    created_at: now.toISOString(),
  };
  if (!(await net.insert(invite))) throw new ApiError(400, 'You have already invited this teacher this month.');
  await notify(net, teacher.id, 'school_invite', `${school.name} invites you ${vacancy ? `to apply for ${vacancy.title}` : 'to look at their open jobs'}.`, vacancy ? `/jobs/${vacancy.id}` : `/schools/${schoolId}`, now);

  if (teacher.email && emailIsConfigured()) {
    const base = appUrl.replace(/\/+$/, '');
    const link = vacancy ? `${base}/jobs/${encodeURIComponent(vacancy.id)}` : `${base}/schools/${encodeURIComponent(schoolId)}`;
    const first = teacher.name.split(/\s+/)[0];
    const what = vacancy ? `to apply for ${vacancy.title}` : 'to look at their open jobs';
    await sendEmail({
      to: teacher.email,
      kind: 'interview',
      fromName: school.name,
      subject: `${school.name} invites you ${what}`,
      text: `Hello ${first},\n\n${school.name} saw your profile on Edcruiter and invites you ${what}.${invite.message ? `\n\nTheir message: ${invite.message}` : ''}\n\n${link}\n\nYou do not have to reply. To stop schools finding you, change who can see your page: ${base}/teacher/account\n\nEdcruiter`,
      html: `<p>Hello ${escapeHtml(first)},</p><p>${escapeHtml(school.name)} saw your profile on Edcruiter and invites you ${escapeHtml(what)}.</p>${invite.message ? `<p>Their message: ${escapeHtml(invite.message)}</p>` : ''}<p><a href="${link}">${vacancy ? 'See the job' : 'See the school'}</a></p><p>You do not have to reply. <a href="${base}/teacher/account">Change who can see your page</a>.</p><p>Edcruiter</p>`,
    }).catch(() => undefined);
  }
  return invite;
}

/** The invitations a teacher has had, newest first. */
export async function myInvites(net: NetworkStore, teacherId: string) {
  return (await net.list('talent_invite', { teacher_id: teacherId }, 50)).map((i) => ({
    school_id: i.school_id,
    school_name: db.getSchoolById(i.school_id)?.name ?? 'A school',
    vacancy_id: i.ref_id,
    vacancy_title: i.vacancy_title,
    message: i.message,
    at: i.created_at,
  }));
}
