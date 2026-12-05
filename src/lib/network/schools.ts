/**
 * Phase 2: school pages, following schools, and job alerts. Server only.
 *
 * A school page shows only what the school chose to write, its campuses and
 * its open vacancies. Followers are counted, never listed to anyone.
 */
import { db } from '../db';
import { emailIsConfigured, sendEmail } from '../emailClient';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import type { PublicVacancy } from '../types';
import { cleanPhoto, PageInputError } from './page';
import { getNetworkStore } from './records';
import type { AlertPref, NetworkStore, SchoolPage } from './types';
import { escapeHtml } from '../fairs/invites';
import { getTeacherStore } from '../teacherAccounts/store';
import { sendPlatformTemplate } from '../whatsappClient';

const bad = (message: string) => new ApiError(400, message);
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const para = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');

export interface JobCard {
  id: string;
  title: string;
  subject: string;
  segment: string;
  location: string;
  salary_range: string;
  posted_date: string;
}

export interface SchoolView {
  id: string;
  name: string;
  logo_url: string;
  board: string;
  tagline: string;
  about: string;
  website: string;
  why_join: string[];
  photos: string[];
  salary_note: string;
  campuses: { name: string; location: string }[];
  jobs: JobCard[];
  followers: number;
  /** For a signed-in teacher. */
  following?: boolean;
}

const jobCard = (j: PublicVacancy): JobCard => ({
  id: j.id, title: j.title, subject: j.subject, segment: j.segment, location: j.location, salary_range: j.salary_range, posted_date: j.posted_date,
});

/** Active schools only: a suspended or closed school has no page. */
function activeSchool(schoolId: string) {
  const school = db.getSchoolById(schoolId);
  return school && school.status !== 'suspended' ? school : null;
}

export async function schoolView(net: NetworkStore, schoolId: string, teacherId?: string | null): Promise<SchoolView | null> {
  const school = activeSchool(schoolId);
  if (!school) return null;
  const page = await net.get('school_page', schoolId);
  const jobs = db.getPublicJobs().filter((j) => j.school_id === schoolId);
  // A school with neither a page nor an open job has nothing to show.
  if (!page && jobs.length === 0) return null;
  const view: SchoolView = {
    id: school.id,
    name: school.name,
    logo_url: school.logo_url ?? '',
    board: school.curriculum_guidelines?.board ?? '',
    tagline: page?.tagline ?? '',
    about: page?.about ?? '',
    website: page?.website ?? '',
    why_join: page?.why_join ?? [],
    photos: page?.photos ?? [],
    salary_note: page?.salary_note ?? '',
    campuses: (school.branches ?? []).map((b) => ({ name: b.name, location: b.location })),
    jobs: jobs.map(jobCard),
    followers: await net.count('follow', { school_id: schoolId }),
  };
  if (teacherId) view.following = !!(await net.get('follow', `follow_${teacherId}_${schoolId}`));
  return view;
}

/** The directory: every active school with a page or an open job. */
export async function schoolList(net: NetworkStore) {
  const pages = new Map((await net.list('school_page')).map((p) => [p.school_id, p]));
  const jobs = db.getPublicJobs();
  const ids = new Set([...pages.keys(), ...jobs.map((j) => j.school_id)]);
  const out = [];
  for (const id of ids) {
    const school = activeSchool(id);
    if (!school) continue;
    const page = pages.get(id);
    out.push({
      id,
      name: school.name,
      logo_url: school.logo_url ?? '',
      tagline: page?.tagline ?? '',
      cities: [...new Set((school.branches ?? []).map((b) => b.location).filter(Boolean))].slice(0, 4),
      open_jobs: jobs.filter((j) => j.school_id === id).length,
    });
  }
  return out.sort((a, b) => b.open_jobs - a.open_jobs || a.name.localeCompare(b.name));
}

export async function saveSchoolPage(net: NetworkStore, schoolId: string, raw: Record<string, unknown>, now = new Date()): Promise<SchoolPage> {
  if (!activeSchool(schoolId)) throw new ApiError(404, 'School not found.');
  let website = line(raw.website, 200);
  if (website) {
    try {
      const u = new URL(/^https?:\/\//.test(website) ? website : `https://${website}`);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
      website = u.toString();
    } catch {
      throw bad('The website is not a web address.');
    }
  }
  let photos: string[];
  try {
    photos = (Array.isArray(raw.photos) ? raw.photos : []).slice(0, 4).map(cleanPhoto).filter(Boolean);
  } catch (e) {
    if (e instanceof PageInputError) throw bad(e.message);
    throw e;
  }
  const current = await net.get('school_page', schoolId);
  const page: SchoolPage = {
    kind: 'school_page',
    id: schoolId,
    school_id: schoolId,
    tagline: line(raw.tagline, 120),
    about: para(raw.about, 2000),
    website,
    why_join: (Array.isArray(raw.why_join) ? raw.why_join : []).map((x) => line(x, 120)).filter(Boolean).slice(0, 8),
    photos,
    salary_note: line(raw.salary_note, 200),
    created_at: current?.created_at ?? now.toISOString(),
    updated_at: now.toISOString(),
  };
  if (current) await net.update('school_page', schoolId, page);
  else await net.insert(page);
  return page;
}

// ---------------------------------------------------------------- following and alerts

export async function setFollow(net: NetworkStore, teacher: Teacher, schoolId: unknown, on: boolean, now = new Date()): Promise<boolean> {
  if (typeof schoolId !== 'string' || !activeSchool(schoolId)) throw new ApiError(404, 'School not found.');
  const id = `follow_${teacher.id}_${schoolId}`;
  if (on) await net.insert({ kind: 'follow', id, teacher_id: teacher.id, school_id: schoolId, created_at: now.toISOString() });
  else await net.remove(id);
  return on;
}

export async function myFollows(net: NetworkStore, teacherId: string) {
  const follows = await net.list('follow', { teacher_id: teacherId });
  return follows
    .map((f) => ({ id: f.school_id, name: db.getSchoolById(f.school_id)?.name ?? '' }))
    .filter((s) => s.name);
}

const defaultPref = (teacherId: string, now: Date): AlertPref => ({
  kind: 'alert_pref', id: `alert_${teacherId}`, teacher_id: teacherId, followed: true, subjects: [], city: '',
  created_at: now.toISOString(), updated_at: now.toISOString(),
});

export async function alertPref(net: NetworkStore, teacherId: string): Promise<AlertPref> {
  return (await net.get('alert_pref', `alert_${teacherId}`)) ?? defaultPref(teacherId, new Date());
}

export async function saveAlertPref(net: NetworkStore, teacher: Teacher, raw: Record<string, unknown>, now = new Date()): Promise<AlertPref> {
  const current = await net.get('alert_pref', `alert_${teacher.id}`);
  const subjects = (Array.isArray(raw.subjects) ? raw.subjects : []).map((s) => line(s, 60)).filter(Boolean).slice(0, 10);
  const next: AlertPref = {
    ...(current ?? defaultPref(teacher.id, now)),
    followed: raw.followed !== false,
    subjects: [...new Set(subjects)],
    city: line(raw.city, 60),
    whatsapp: raw.whatsapp === true,
    updated_at: now.toISOString(),
  };
  if (current) await net.update('alert_pref', next.id, next);
  else await net.insert(next);
  return next;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Which open jobs a teacher should hear about now. */
export function jobsFor(pref: AlertPref, followed: Set<string>, jobs: PublicVacancy[], since: string): PublicVacancy[] {
  const subjects = pref.subjects.map(norm);
  const city = norm(pref.city);
  return jobs.filter((j) => {
    // Older vacancies said "Just now" instead of a date: never treat those as new.
    if (!/^\d{4}-\d{2}-\d{2}/.test(j.posted_date || '') || j.posted_date < since) return false;
    if (pref.followed && followed.has(j.school_id)) return true;
    if (subjects.length === 0) return false;
    const subjectOk = subjects.some((s) => norm(j.subject).includes(s) || norm(j.title).includes(s));
    return subjectOk && (!city || norm(j.location).includes(city));
  });
}

const MAX_PER_EMAIL = 10;
/** On WhatsApp, only the newest few: one message each. */
const MAX_PER_WHATSAPP = 3;

/** WhatsApp alerts go only once the job_alert template is approved and this is switched on. */
export const whatsappAlertsOn = () => process.env.WHATSAPP_JOB_ALERTS === 'on';
/** Jobs older than this are never sent, so a new follower is not flooded. */
const FRESH_DAYS = 14;

/** Emails each teacher the new jobs they asked for, once each. Returns how many emails went. */
export async function runJobAlerts(net: NetworkStore, teachers: TeacherStore, appUrl: string, now = new Date()): Promise<number> {
  const byEmail = emailIsConfigured();
  const byWhatsApp = whatsappAlertsOn();
  if (!byEmail && !byWhatsApp) return 0;
  const jobs = db.getPublicJobs();
  if (jobs.length === 0) return 0;
  const prefs = new Map((await net.list('alert_pref')).map((p) => [p.teacher_id, p]));
  const followsByTeacher = new Map<string, Set<string>>();
  const firstFollow = new Map<string, string>();
  for (const f of await net.list('follow')) {
    if (!followsByTeacher.has(f.teacher_id)) followsByTeacher.set(f.teacher_id, new Set());
    followsByTeacher.get(f.teacher_id)!.add(f.school_id);
    const prev = firstFollow.get(f.teacher_id);
    if (!prev || f.created_at < prev) firstFollow.set(f.teacher_id, f.created_at);
  }
  const fresh = new Date(now.getTime() - FRESH_DAYS * 86_400_000).toISOString();
  let sent = 0;
  for (const teacherId of new Set([...prefs.keys(), ...followsByTeacher.keys()])) {
    const pref = prefs.get(teacherId) ?? defaultPref(teacherId, new Date(firstFollow.get(teacherId) ?? now.toISOString()));
    // Only jobs posted after the teacher asked, and recently.
    const since = [fresh, pref.created_at].sort().pop()!;
    const already = new Set((await net.list('alert_sent', { teacher_id: teacherId })).map((a) => a.ref_id));
    const due = jobsFor(pref, followsByTeacher.get(teacherId) ?? new Set(), jobs, since).filter((j) => !already.has(j.id)).slice(0, MAX_PER_EMAIL);
    if (due.length === 0) continue;
    const teacher = await teachers.getTeacherById(teacherId);
    if (!teacher) continue;
    const base = appUrl.replace(/\/+$/, '');
    let delivered = false;
    if (byWhatsApp && pref.whatsapp && teacher.phone) {
      for (const j of due.slice(0, MAX_PER_WHATSAPP)) {
        const r = await sendPlatformTemplate({
          toRaw: teacher.phone, template: 'job_alert', buttonParam: j.id,
          bodyParams: [teacher.name.split(/\s+/)[0], j.title, j.school_name, j.location || 'India'],
        }).catch(() => null);
        if (r?.ok) delivered = true;
      }
    }
    if (!byEmail || !teacher.email) {
      if (delivered) {
        for (const j of due) await net.insert({ kind: 'alert_sent', id: `sent_${teacherId}_${j.id}`, teacher_id: teacherId, ref_id: j.id, created_at: now.toISOString() });
        sent++;
      }
      continue;
    }
    const list = due.map((j) => `- ${j.title} at ${j.school_name}, ${j.location}${j.salary_range ? ` (${j.salary_range})` : ''}: ${base}/jobs/${j.id}`).join('\n');
    const outcome = await sendEmail({
      to: teacher.email,
      subject: due.length === 1 ? `New job: ${due[0].title} at ${due[0].school_name}` : `${due.length} new teaching jobs for you`,
      text: `Hello ${teacher.name.split(/\s+/)[0]},\n\nNew jobs you asked to hear about:\n\n${list}\n\nChange your job alerts: ${base}/teacher/account\n\nEdcruiter`,
      html: `<p>Hello ${escapeHtml(teacher.name.split(/\s+/)[0])},</p><p>New jobs you asked to hear about:</p><ul>${due
        .map((j) => `<li><a href="${base}/jobs/${encodeURIComponent(j.id)}">${escapeHtml(j.title)}</a> at ${escapeHtml(j.school_name)}, ${escapeHtml(j.location)}${j.salary_range ? ` (${escapeHtml(j.salary_range)})` : ''}</li>`)
        .join('')}</ul><p><a href="${base}/teacher/account">Change your job alerts</a></p><p>Edcruiter</p>`,
    }).catch(() => null);
    if (!outcome && !delivered) continue;
    for (const j of due) {
      await net.insert({ kind: 'alert_sent', id: `sent_${teacherId}_${j.id}`, teacher_id: teacherId, ref_id: j.id, created_at: now.toISOString() });
    }
    sent++;
  }
  return sent;
}

const g = globalThis as unknown as { __jobAlertTimer?: ReturnType<typeof setInterval> };

/** Checks for new jobs every 30 minutes while the server runs. */
export function ensureJobAlerts(): void {
  if (g.__jobAlertTimer || process.env.NODE_ENV === 'test' || process.env.CRON_SECRET) return;
  g.__jobAlertTimer = setInterval(() => {
    const net = getNetworkStore();
    const teachers = getTeacherStore();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (net && teachers && appUrl) void runJobAlerts(net, teachers, appUrl).catch((e) => console.warn('[network] job alerts failed:', e instanceof Error ? e.message : e));
  }, 30 * 60_000);
  g.__jobAlertTimer.unref?.();
}
