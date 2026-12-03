/**
 * Schools finding teachers. Only teachers who registered for the fair and
 * said schools may find them are shown, and never with their full name or
 * how to reach them: a school learns those only when the teacher applies.
 * Server only.
 */
import { createHash } from 'crypto';
import { db } from '../db';
import { emailIsConfigured, sendEmail } from '../emailClient';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import { boothLimits, takingApplications, text } from './rules';
import { testBadges } from './service';
import type { Booth, Fair, FairStore, Invite } from './types';

const bad = (message: string) => new ApiError(400, message);

async function boothForSearch(store: FairStore, fair: Fair, schoolId: string): Promise<Booth> {
  const booth = await store.get('booth', `booth_${fair.slug}_${schoolId}`);
  if (!booth || booth.payment !== 'paid') throw bad('Pay for your booth first.');
  if (boothLimits(booth.package, booth.addons).invites <= 0) throw bad('Your booth does not include searching teachers. Choose a bigger booth or buy invites.');
  return booth;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';
/** What a school gets to point at a teacher: not their account id, which would follow them from fair to fair. */
const refOf = (registrationId: string) => `t_${createHash('sha256').update(`fair-search:${registrationId}`).digest('hex').slice(0, 20)}`;

const has = (list: string[], q: string) => !q || list.some((x) => x.toLowerCase().includes(q));

export interface TeacherQuery {
  subject?: unknown;
  location?: unknown;
  grade?: unknown;
}

export async function searchTeachers(store: FairStore, teachers: TeacherStore, fair: Fair, schoolId: string, query: TeacherQuery) {
  const booth = await boothForSearch(store, fair, schoolId);
  const subject = text(query.subject, 60).toLowerCase();
  const location = text(query.location, 60).toLowerCase();
  const grade = text(query.grade, 60).toLowerCase();
  const [registrations, invites, applications, badges] = await Promise.all([
    store.list('registration', { fair_id: fair.id }),
    store.list('invite', { fair_id: fair.id, school_id: schoolId }),
    store.list('application', { fair_id: fair.id, school_id: schoolId }),
    testBadges(store, fair),
  ]);
  const out = [];
  for (const reg of registrations.filter((r) => r.open_to_invites && !r.blocked)) {
    const profile = await teachers.getProfile(reg.teacher_id);
    if (!profile) continue;
    if (!has(profile.subjects, subject) || !has(profile.grades, grade) || (location && !profile.location.toLowerCase().includes(location))) continue;
    const teacher = await teachers.getTeacherById(reg.teacher_id);
    if (!teacher) continue;
    out.push({
      id: refOf(reg.id),
      first_name: firstName(teacher.name),
      location: profile.location, subjects: profile.subjects, grades: profile.grades, boards: profile.boards, languages: profile.languages,
      qualification: profile.qualification, experience_band: profile.experience_band,
      expected_salary_monthly: profile.expected_salary_monthly, notice_period: profile.notice_period,
      about: profile.about.slice(0, 400),
      badge: badges.get(reg.teacher_id) ?? null,
      invited: invites.some((i) => i.teacher_id === reg.teacher_id),
      applied: applications.some((a) => a.teacher_id === reg.teacher_id),
    });
    if (out.length >= 60) break;
  }
  const limit = boothLimits(booth.package, booth.addons).invites;
  return { teachers: out, invites_left: Math.max(0, limit - invites.length), invites_total: limit };
}

export async function inviteTeacher(
  store: FairStore, teachers: TeacherStore, fair: Fair, schoolId: string, registrationId: unknown, vacancyId: unknown, messageRaw: unknown,
  appUrl: string, now: Date = new Date(),
): Promise<Invite> {
  if (!takingApplications(fair, now)) throw bad('This fair is not taking applications, so teachers cannot answer an invitation.');
  const booth = await boothForSearch(store, fair, schoolId);
  const reg = typeof registrationId === 'string'
    ? (await store.list('registration', { fair_id: fair.id })).find((r) => refOf(r.id) === registrationId) ?? null
    : null;
  if (!reg || reg.fair_id !== fair.id || !reg.open_to_invites || reg.blocked) throw new ApiError(404, 'Teacher not found.');
  const vacancy = booth.vacancies.find((v) => v.id === vacancyId);
  if (!vacancy) throw bad('Choose the vacancy to invite them to.');
  const used = (await store.list('invite', { fair_id: fair.id, school_id: schoolId })).length;
  if (used >= boothLimits(booth.package, booth.addons).invites) throw bad('You have used all your invites.');

  const invite: Invite = {
    kind: 'invite', id: `inv_${booth.id}_${reg.teacher_id}`, fair_id: fair.id, booth_id: booth.id, school_id: schoolId, teacher_id: reg.teacher_id,
    vacancy_id: vacancy.id, vacancy_title: vacancy.title, message: text(messageRaw, 300), created_at: now.toISOString(),
  };
  if (!(await store.insert(invite))) throw bad('You have already invited this teacher.');

  const teacher = await teachers.getTeacherById(reg.teacher_id);
  const school = db.getSchoolById(schoolId)?.name ?? 'A school';
  if (teacher?.email && emailIsConfigured()) {
    const link = `${appUrl.replace(/\/+$/, '')}/fairs/${fair.slug}`;
    const note = invite.message ? `\n\nTheir message: ${invite.message}` : '';
    await sendEmail({
      to: teacher.email,
      kind: 'interview',
      fromName: school,
      subject: `${school} invites you to apply at ${fair.name}`,
      text: `Hello ${firstName(teacher.name)},\n\n${school} saw your profile at ${fair.name} and invites you to apply for ${vacancy.title}.${note}\n\nOpen the fair to apply: ${link}\n\nYou do not have to apply. Edcruiter`,
      html: `<p>Hello ${escapeHtml(firstName(teacher.name))},</p><p>${escapeHtml(school)} saw your profile at ${escapeHtml(fair.name)} and invites you to apply for <strong>${escapeHtml(vacancy.title)}</strong>.</p>${invite.message ? `<p>Their message: ${escapeHtml(invite.message)}</p>` : ''}<p><a href="${link}">Open the fair to apply</a></p><p>You do not have to apply.<br>Edcruiter</p>`,
    }).catch(() => undefined);
  }
  return invite;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
