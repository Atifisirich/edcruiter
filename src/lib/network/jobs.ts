/**
 * Jobs inside the teacher network, and schools boosting a job. Server only.
 *
 * Teachers see every open job, the ones that suit them first, and can save
 * jobs. A school can boost a job for 7 days: it then shows as a promoted card
 * in teachers' feeds and at the top of Jobs, to teachers it suits first.
 */
import { db } from '../db';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import type { PublicVacancy } from '../types';
import { postedLabel, salaryLabel } from '../vacancy';
import type { JobBoost, NetworkStore } from './types';

export const BOOST_DAYS = 7;
/** Boosts a school may run at once. */
export const MAX_ACTIVE_BOOSTS = 2;
const MAX_RESULTS = 100;

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const boostId = (jobId: string) => `boost_${jobId}`;
const savedId = (teacherId: string, jobId: string) => `saved_${teacherId}_${jobId}`;

export interface TeacherJob {
  id: string;
  title: string;
  subject: string;
  segment: string;
  board: string;
  location: string;
  salary: string;
  posted: string;
  posted_date: string;
  openings: number;
  school: { id: string; name: string; logo: string };
  promoted: boolean;
  saved: boolean;
}

interface Viewer {
  saved: Set<string>;
  subjects: string[];
  city: string;
  followed: Set<string>;
}

async function viewerOf(net: NetworkStore, teachers: TeacherStore, teacherId: string): Promise<Viewer> {
  const [profile, saved, follows] = await Promise.all([
    teachers.getProfile(teacherId),
    net.list('saved_job', { teacher_id: teacherId }, 500),
    net.list('follow', { teacher_id: teacherId }, 500),
  ]);
  return {
    saved: new Set(saved.map((s) => s.ref_id)),
    subjects: (profile?.subjects ?? []).map(norm).filter(Boolean),
    city: norm((profile?.location ?? '').split(',')[0]),
    followed: new Set(follows.map((f) => f.school_id)),
  };
}

/** How well a job suits a teacher: 0 is not at all. */
export function fit(j: PublicVacancy, v: Pick<Viewer, 'subjects' | 'city' | 'followed'>): number {
  let score = 0;
  if (v.subjects.some((s) => norm(j.subject).includes(s) || norm(j.title).includes(s))) score += 3;
  if (v.city && norm(j.location).includes(v.city)) score += 2;
  if (v.followed.has(j.school_id)) score += 2;
  return score;
}

function view(j: PublicVacancy, v: Viewer, promoted = false): TeacherJob {
  const school = db.getSchoolById(j.school_id);
  return {
    id: j.id, title: j.title, subject: j.subject, segment: j.segment, board: j.board, location: j.location,
    salary: salaryLabel(j), posted: postedLabel(j), posted_date: j.posted_date, openings: Math.max(1, j.openings ?? 1),
    school: { id: j.school_id, name: school?.name ?? j.school_name, logo: school?.logo_url ?? '' },
    promoted, saved: v.saved.has(j.id),
  };
}

const newestFirst = (a: PublicVacancy, b: PublicVacancy) => (b.posted_date || '').localeCompare(a.posted_date || '');

/** Boosts still running, for jobs still open. */
export async function activeBoosts(net: NetworkStore, now = new Date()): Promise<{ boost: JobBoost; job: PublicVacancy }[]> {
  const open = new Map(db.getPublicJobs().map((j) => [j.id, j]));
  const at = now.toISOString();
  return (await net.list('job_boost', {}, 500))
    .filter((b) => b.ends_at > at && open.has(b.ref_id))
    .map((boost) => ({ boost, job: open.get(boost.ref_id)! }));
}

/** Promoted jobs for this teacher, the ones that suit them first. Counts a view for each one shown. */
export async function promotedFor(net: NetworkStore, teachers: TeacherStore, teacherId: string, n: number, now = new Date()): Promise<TeacherJob[]> {
  const boosts = await activeBoosts(net, now);
  if (boosts.length === 0) return [];
  const v = await viewerOf(net, teachers, teacherId);
  // Among equally good fits, a different one each time.
  const picked = boosts
    .map((b) => ({ ...b, score: fit(b.job, v) + Math.random() }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
  for (const p of picked) await net.update('job_boost', p.boost.id, { views: (p.boost.views ?? 0) + 1 }).catch(() => undefined);
  return picked.map((p) => view(p.job, v, true));
}

export interface JobsQuery { q?: unknown; subject?: unknown; city?: unknown; saved?: unknown }

/** The Jobs tab: promoted, jobs for you, and all open jobs matching the search. */
export async function teacherJobs(net: NetworkStore, teachers: TeacherStore, teacherId: string, query: JobsQuery, now = new Date()) {
  const v = await viewerOf(net, teachers, teacherId);
  const jobs = db.getPublicJobs().slice().sort(newestFirst);
  const q = line(query.q, 80).toLowerCase();
  const subject = norm(line(query.subject, 60));
  const city = norm(line(query.city, 60));
  const savedOnly = query.saved === '1' || query.saved === true;
  const filtering = !!(q || subject || city || savedOnly);

  const results = jobs.filter((j) => {
    if (savedOnly && !v.saved.has(j.id)) return false;
    if (subject && !norm(`${j.subject} ${j.title}`).includes(subject)) return false;
    if (city && !norm(`${j.location} ${j.branch}`).includes(city)) return false;
    if (q) {
      const hay = `${j.title} ${j.subject} ${j.segment} ${j.board} ${j.location} ${j.school_name}`.toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }).slice(0, MAX_RESULTS);

  const forYou = filtering ? [] : jobs
    .map((j) => ({ j, score: fit(j, v) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || newestFirst(a.j, b.j))
    .slice(0, 6)
    .map((x) => view(x.j, v));

  return {
    promoted: filtering ? [] : await promotedFor(net, teachers, teacherId, 2, now),
    for_you: forYou,
    results: results.map((j) => view(j, v)),
    total_open: jobs.length,
    saved_count: v.saved.size,
    has_profile: v.subjects.length > 0 || !!v.city,
  };
}

/** A few jobs for the feed's side column. */
export async function jobsForYou(net: NetworkStore, teachers: TeacherStore, teacherId: string, n = 3): Promise<TeacherJob[]> {
  const v = await viewerOf(net, teachers, teacherId);
  const jobs = db.getPublicJobs().slice().sort(newestFirst);
  const ranked = jobs.map((j) => ({ j, score: fit(j, v) })).sort((a, b) => b.score - a.score || newestFirst(a.j, b.j));
  return ranked.slice(0, n).map((x) => view(x.j, v));
}

export async function saveJob(net: NetworkStore, teacher: Teacher, jobId: unknown, on: boolean, now = new Date()): Promise<boolean> {
  if (typeof jobId !== 'string' || !db.getJobById(jobId)) throw new ApiError(404, 'Job not found.');
  const id = savedId(teacher.id, jobId);
  if (!on) { await net.remove(id); return false; }
  const count = await net.count('saved_job', { teacher_id: teacher.id });
  if (count >= 300) throw new ApiError(400, 'You have saved many jobs. Remove some first.');
  await net.insert({ kind: 'saved_job', id, teacher_id: teacher.id, ref_id: jobId, created_at: now.toISOString() });
  return true;
}

/** A teacher opened a promoted job. */
export async function boostClicked(net: NetworkStore, jobId: unknown): Promise<void> {
  if (typeof jobId !== 'string') return;
  const b = await net.get('job_boost', boostId(jobId));
  if (b) await net.update('job_boost', b.id, { clicks: (b.clicks ?? 0) + 1 });
}

// ---------------------------------------------------------------- schools

export interface BoostRow {
  job_id: string;
  title: string;
  location: string;
  open: boolean;
  boost: { active: boolean; ends_at: string; views: number; clicks: number } | null;
}

/** A school's open jobs, each with its boost. */
export async function schoolBoosts(net: NetworkStore, schoolId: string, now = new Date()): Promise<{ rows: BoostRow[]; active: number; max: number; days: number }> {
  const at = now.toISOString();
  const boosts = new Map((await net.list('job_boost', { school_id: schoolId }, 500)).map((b) => [b.ref_id, b]));
  const rows = db.getJobsBySchool(schoolId)
    .filter((j) => j.status === 'active' || boosts.has(j.id))
    .sort(newestFirst)
    .map((j) => {
      const b = boosts.get(j.id);
      return {
        job_id: j.id, title: j.title, location: j.location, open: j.status === 'active',
        boost: b ? { active: b.ends_at > at && j.status === 'active', ends_at: b.ends_at, views: b.views ?? 0, clicks: b.clicks ?? 0 } : null,
      };
    });
  return { rows, active: rows.filter((r) => r.boost?.active).length, max: MAX_ACTIVE_BOOSTS, days: BOOST_DAYS };
}

export async function boostJob(net: NetworkStore, schoolId: string, jobId: unknown, now = new Date()): Promise<JobBoost> {
  const job = typeof jobId === 'string' ? db.getJobById(jobId) : undefined;
  if (!job || job.school_id !== schoolId) throw new ApiError(404, 'Job not found.');
  if (job.status !== 'active') throw new ApiError(400, 'Only an open job can be boosted. Open it again first.');
  const school = db.getSchoolById(schoolId);
  if (!school || school.status === 'suspended') throw new ApiError(403, 'Your school cannot boost jobs right now.');
  const at = now.toISOString();
  const id = boostId(job.id);
  const current = await net.get('job_boost', id);
  const ends = new Date(now.getTime() + BOOST_DAYS * 86_400_000).toISOString();
  if (current && current.ends_at > at) return current;
  const running = (await net.list('job_boost', { school_id: schoolId }, 500)).filter((b) => b.ends_at > at).length;
  if (running >= MAX_ACTIVE_BOOSTS) throw new ApiError(400, `You can boost ${MAX_ACTIVE_BOOSTS} jobs at a time. Stop one first, or wait for one to end.`);
  if (current) {
    // Boosted before: start again, keeping the old counts.
    return (await net.update('job_boost', id, { ends_at: ends, updated_at: at }))!;
  }
  const boost: JobBoost = { kind: 'job_boost', id, school_id: schoolId, ref_id: job.id, ends_at: ends, clicks: 0, views: 0, created_at: at, updated_at: at };
  await net.insert(boost);
  return boost;
}

export async function stopBoost(net: NetworkStore, schoolId: string, jobId: unknown, now = new Date()): Promise<void> {
  if (typeof jobId !== 'string') throw new ApiError(400, 'Which job?');
  const b = await net.get('job_boost', boostId(jobId));
  if (!b || b.school_id !== schoolId) throw new ApiError(404, 'That job is not boosted.');
  const at = now.toISOString();
  if (b.ends_at > at) await net.update('job_boost', b.id, { ends_at: at, updated_at: at });
}
