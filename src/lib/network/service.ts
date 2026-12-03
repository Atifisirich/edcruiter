/**
 * Teacher profile pages: the teacher's own page, saving it, and what others
 * may see. Server only.
 *
 * Who sees a page:
 *   - 'public'  anyone with the link;
 *   - 'schools' signed-in staff of a school on Edcruiter, and the super admin;
 *   - 'hidden'  only the teacher.
 * Nobody but the teacher ever sees the email or phone number. Expected salary
 * and notice period are shown to school staff only.
 */
import { randomBytes } from 'crypto';
import { getFairStore } from '../fairs/store';
import { PASS_MARK } from '../fairs/service';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherProfile, TeacherStore } from '../teacherAccounts/types';
import { cleanPageInput, completeness, handleFromName, PageInputError, type TeacherPage } from './page';
import { passedCourses } from './courses';
import { getNetworkStore } from './records';
import type { PageStore } from './store';

export type Viewer = 'owner' | 'school' | 'public';

export interface Badge {
  id: string;
  label: string;
}

/** What a page shows. Contact details are never part of it. */
export interface PageView {
  handle: string;
  name: string;
  visibility: TeacherPage['visibility'];
  open_to_work: boolean;
  headline: string;
  photo: string;
  demo_video_url: string;
  location: string;
  about: string;
  subjects: string[];
  grades: string[];
  boards: string[];
  languages: string[];
  qualification: string;
  experience_band: string;
  experience: TeacherPage['experience'];
  education: TeacherPage['education'];
  certificates: TeacherPage['certificates'];
  skills: string[];
  badges: Badge[];
  /** School staff and the teacher only. */
  expected_salary_monthly?: number | null;
  notice_period?: string;
  updated_at: string;
}

const emptyProfile = (teacherId: string): TeacherProfile => ({
  teacher_id: teacherId, location: '', subjects: [], grades: [], boards: [], languages: [], qualification: '',
  experience_band: '', current_employer: '', expected_salary_monthly: null, notice_period: '', about: '', updated_at: '',
});

const random = () => randomBytes(3).toString('hex').slice(0, 4);

/** The teacher's page, made the first time it is asked for. New pages are seen by nobody else until the teacher chooses. */
export async function pageOf(pages: PageStore, teacher: Teacher, now = new Date()): Promise<TeacherPage> {
  const found = await pages.byTeacher(teacher.id);
  if (found) return found;
  for (let attempt = 0; attempt < 5; attempt++) {
    const page: TeacherPage = {
      teacher_id: teacher.id,
      handle: handleFromName(teacher.name, random()),
      visibility: 'hidden',
      open_to_work: false,
      headline: '', photo: '', demo_video_url: '',
      experience: [], education: [], certificates: [], skills: [],
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    if (await pages.save(page)) return page;
  }
  throw new ApiError(500, 'Could not make your page. Please try again.');
}

export async function savePage(pages: PageStore, teacher: Teacher, raw: Record<string, unknown>, now = new Date()): Promise<TeacherPage> {
  let changes: Partial<TeacherPage>;
  try {
    changes = cleanPageInput(raw);
  } catch (e) {
    if (e instanceof PageInputError) throw new ApiError(400, e.message);
    throw e;
  }
  const current = await pageOf(pages, teacher, now);
  const next: TeacherPage = { ...current, ...changes, teacher_id: teacher.id, created_at: current.created_at, updated_at: now.toISOString() };
  if (!(await pages.save(next))) throw new ApiError(409, 'That page address is taken. Try another.');
  return next;
}

/** Badges a teacher earned on Edcruiter. Only things Edcruiter itself checked. */
export async function badgesOf(teacher: Teacher): Promise<Badge[]> {
  const badges: Badge[] = [];
  if (teacher.email_verified_at) badges.push({ id: 'email', label: 'Email verified' });
  const fairs = getFairStore();
  if (fairs) {
    try {
      const careers = await fairs.list('career', { teacher_id: teacher.id });
      const best = new Map<string, number>();
      for (const c of careers) {
        for (const t of c.tests) {
          if (t.score !== null && t.score >= PASS_MARK) best.set(t.subject, Math.max(best.get(t.subject) ?? 0, t.score));
        }
      }
      for (const [subject, score] of best) badges.push({ id: `test:${subject}`, label: `${subject} test passed (${score}%)` });
      if (careers.some((c) => c.cv.length > 0)) badges.push({ id: 'cv', label: 'CV reviewed' });
    } catch (e) {
      // A badge is a nice extra: never fail the page for it.
      console.warn('[network] badges:', e instanceof Error ? e.message : e);
    }
  }
  const net = getNetworkStore();
  if (net) {
    try {
      for (const c of await passedCourses(net, teacher.id)) badges.push({ id: `course:${c.certificate_id}`, label: `Course: ${c.title}` });
    } catch (e) {
      console.warn('[network] course badges:', e instanceof Error ? e.message : e);
    }
  }
  return badges;
}

export function canSee(page: TeacherPage, viewer: Viewer): boolean {
  if (viewer === 'owner') return true;
  if (page.visibility === 'public') return true;
  return page.visibility === 'schools' && viewer === 'school';
}

/** The page as this viewer may see it, or null: not found and not allowed look the same, so a hidden page cannot be detected. */
export async function viewPage(
  pages: PageStore, teachers: TeacherStore, handle: string, viewer: { school: boolean; teacherId?: string | null },
): Promise<PageView | null> {
  const page = await pages.byHandle(handle.toLowerCase());
  if (!page) return null;
  const who: Viewer = viewer.teacherId && viewer.teacherId === page.teacher_id ? 'owner' : viewer.school ? 'school' : 'public';
  if (!canSee(page, who)) return null;
  const teacher = await teachers.getTeacherById(page.teacher_id);
  if (!teacher) return null;
  const profile = (await teachers.getProfile(teacher.id)) ?? emptyProfile(teacher.id);
  const view: PageView = {
    handle: page.handle,
    name: teacher.name,
    visibility: page.visibility,
    open_to_work: page.open_to_work,
    headline: page.headline,
    photo: page.photo,
    demo_video_url: page.demo_video_url,
    location: profile.location,
    about: profile.about,
    subjects: profile.subjects,
    grades: profile.grades,
    boards: profile.boards,
    languages: profile.languages,
    qualification: profile.qualification,
    experience_band: profile.experience_band,
    experience: page.experience,
    education: page.education,
    certificates: page.certificates,
    skills: page.skills,
    badges: await badgesOf(teacher),
    updated_at: page.updated_at,
  };
  if (who !== 'public') {
    view.expected_salary_monthly = profile.expected_salary_monthly;
    view.notice_period = profile.notice_period;
  }
  return view;
}

/** What the teacher's own editor needs. */
export async function editorView(pages: PageStore, teachers: TeacherStore, teacher: Teacher) {
  const page = await pageOf(pages, teacher);
  const profile = (await teachers.getProfile(teacher.id)) ?? emptyProfile(teacher.id);
  return { page, completeness: completeness(page, profile), badges: await badgesOf(teacher) };
}
