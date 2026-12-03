/**
 * Phase 3: short training courses with a certificate. Server only.
 *
 * Edcruiter (the super admin) writes a course: lessons, each a video link and
 * notes, and a short quiz. A teacher works through the lessons, takes the quiz,
 * and on passing gets a certificate page anyone can check, plus a badge on
 * their profile. Quiz answers never leave the server.
 */
import { randomBytes } from 'crypto';
import { ApiError } from '../teacherAccounts/service';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import { cleanVideoUrl, PageInputError } from './page';
import type { Course, CourseQuestion, Enrolment, Lesson, NetworkStore } from './types';

const bad = (message: string) => new ApiError(400, message);
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const para = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

export const COURSE_LIMITS = { lessons: 20, questions: 30, options: 6 };

function cleanSlug(v: unknown): string {
  const s = line(v, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!/^[a-z0-9][a-z0-9-]{2,59}$/.test(s)) throw bad('The web name needs at least 3 letters or numbers.');
  return s;
}

/** The super admin saves a course. Creates it when the slug is new. */
export async function saveCourse(net: NetworkStore, raw: Record<string, unknown>, now = new Date()): Promise<Course> {
  const slug = cleanSlug(raw.slug);
  const title = line(raw.title, 120);
  if (!title) throw bad('Give the course a title.');
  let lessons: Lesson[];
  try {
    lessons = arr(raw.lessons).slice(0, COURSE_LIMITS.lessons).map((l, i) => {
      const o = (l ?? {}) as Record<string, unknown>;
      const t = line(o.title, 120);
      if (!t) throw bad(`Lesson ${i + 1} needs a title.`);
      return { id: line(o.id, 40) || `l${i + 1}_${randomBytes(3).toString('hex')}`, title: t, video_url: o.video_url ? cleanVideoUrl(o.video_url) : '', notes: para(o.notes, 4000) };
    });
  } catch (e) {
    if (e instanceof PageInputError) throw bad(e.message);
    throw e;
  }
  const quiz: CourseQuestion[] = arr(raw.quiz).slice(0, COURSE_LIMITS.questions).map((q, i) => {
    const o = (q ?? {}) as Record<string, unknown>;
    const text = line(o.q, 300);
    const options = arr(o.options).map((x) => line(x, 200)).filter(Boolean).slice(0, COURSE_LIMITS.options);
    const answer = Number(o.answer);
    if (!text || options.length < 2) throw bad(`Question ${i + 1} needs the question and at least two answers.`);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) throw bad(`Question ${i + 1}: mark the right answer.`);
    return { q: text, options, answer };
  });
  const passMark = Math.round(Number(raw.pass_mark ?? 70));
  if (!Number.isFinite(passMark) || passMark < 1 || passMark > 100) throw bad('The pass mark is a percentage from 1 to 100.');
  const published = raw.published === true;
  if (published && (lessons.length === 0 || quiz.length === 0)) throw bad('A published course needs at least one lesson and one question.');
  const id = `course_${slug}`;
  const current = await net.get('course', id);
  const course: Course = {
    kind: 'course', id, slug, title, summary: para(raw.summary, 600), lessons, quiz, pass_mark: passMark, published,
    created_at: current?.created_at ?? now.toISOString(), updated_at: now.toISOString(),
  };
  if (current) await net.update('course', id, course);
  else await net.insert(course);
  return course;
}

export async function deleteCourse(net: NetworkStore, slug: unknown) {
  if (typeof slug !== 'string') throw bad('Which course?');
  const id = `course_${slug}`;
  if ((await net.count('enrolment', { ref_id: id })) > 0) throw bad('Teachers have started this course. Unpublish it instead.');
  await net.remove(id);
}

/** Everything, answers included: the super admin only. */
export async function allCourses(net: NetworkStore) {
  const courses = await net.list('course');
  return Promise.all(courses.map(async (c) => ({ ...c, enrolled: await net.count('enrolment', { ref_id: c.id }) })));
}

const enrolmentId = (courseId: string, teacherId: string) => `enr_${courseId}_${teacherId}`;

async function publishedCourse(net: NetworkStore, slug: unknown): Promise<Course> {
  const course = typeof slug === 'string' ? await net.get('course', `course_${slug}`) : null;
  if (!course || !course.published) throw new ApiError(404, 'Course not found.');
  return course;
}

/** Published courses, with the teacher's progress when signed in. */
export async function courseList(net: NetworkStore, teacherId: string | null) {
  const courses = (await net.list('course')).filter((c) => c.published);
  const mine = teacherId ? new Map((await net.list('enrolment', { teacher_id: teacherId })).map((e) => [e.ref_id, e])) : new Map<string, Enrolment>();
  return courses.map((c) => {
    const e = mine.get(c.id);
    return {
      slug: c.slug, title: c.title, summary: c.summary, lessons: c.lessons.length,
      done: e ? e.done_lessons.filter((id) => c.lessons.some((l) => l.id === id)).length : 0,
      passed: !!e?.passed_at, certificate_id: e?.certificate_id || '',
    };
  });
}

/** One course for a teacher: lessons and questions, never the answers. */
export async function courseView(net: NetworkStore, slug: unknown, teacherId: string | null) {
  const course = await publishedCourse(net, slug);
  const e = teacherId ? await net.get('enrolment', enrolmentId(course.id, teacherId)) : null;
  return {
    slug: course.slug, title: course.title, summary: course.summary, lessons: course.lessons, pass_mark: course.pass_mark,
    quiz: course.quiz.map((q) => ({ q: q.q, options: q.options })),
    progress: e ? { done_lessons: e.done_lessons, best_score: e.best_score, passed: !!e.passed_at, certificate_id: e.certificate_id } : null,
  };
}

async function enrolmentOf(net: NetworkStore, course: Course, teacher: Teacher, now: Date): Promise<Enrolment> {
  const id = enrolmentId(course.id, teacher.id);
  const current = await net.get('enrolment', id);
  if (current) return current;
  const e: Enrolment = { kind: 'enrolment', id, teacher_id: teacher.id, ref_id: course.id, done_lessons: [], best_score: null, passed_at: null, certificate_id: '', created_at: now.toISOString() };
  await net.insert(e);
  return e;
}

export async function markLesson(net: NetworkStore, teacher: Teacher, slug: unknown, lessonId: unknown, done: boolean, now = new Date()) {
  const course = await publishedCourse(net, slug);
  if (!course.lessons.some((l) => l.id === lessonId)) throw new ApiError(404, 'Lesson not found.');
  const e = await enrolmentOf(net, course, teacher, now);
  const set = new Set(e.done_lessons);
  if (done) set.add(lessonId as string);
  else set.delete(lessonId as string);
  await net.update('enrolment', e.id, { done_lessons: [...set] });
}

/** Marks the quiz. Passing gives a certificate once; a better score later is kept. */
export async function submitQuiz(net: NetworkStore, teacher: Teacher, slug: unknown, answers: unknown, now = new Date()) {
  const course = await publishedCourse(net, slug);
  const given = arr(answers);
  if (given.length !== course.quiz.length) throw bad('Answer every question.');
  const right = course.quiz.filter((q, i) => Number(given[i]) === q.answer).length;
  const score = Math.round((right / course.quiz.length) * 100);
  const passed = score >= course.pass_mark;
  const e = await enrolmentOf(net, course, teacher, now);
  const patch: Partial<Enrolment> = { best_score: Math.max(e.best_score ?? 0, score) };
  if (passed && !e.passed_at) {
    patch.passed_at = now.toISOString();
    patch.certificate_id = `EC-${randomBytes(5).toString('hex').toUpperCase()}`;
  }
  const next = await net.update('enrolment', e.id, patch);
  return { score, right, total: course.quiz.length, passed, pass_mark: course.pass_mark, certificate_id: next?.certificate_id ?? '' };
}

/** A certificate anyone can check by its number. */
export async function certificate(net: NetworkStore, teachers: TeacherStore, id: string) {
  if (!/^EC-[0-9A-F]{10}$/.test(id)) return null;
  const e = (await net.list('enrolment', {}, 100_000)).find((x) => x.certificate_id === id);
  if (!e?.passed_at) return null;
  const [course, teacher] = await Promise.all([net.get('course', e.ref_id), teachers.getTeacherById(e.teacher_id)]);
  if (!course || !teacher) return null;
  return { id, name: teacher.name, course: course.title, summary: course.summary, lessons: course.lessons.length, score: e.best_score ?? 0, passed_at: e.passed_at };
}

/** Course certificates for profile badges. */
export async function passedCourses(net: NetworkStore, teacherId: string) {
  const done = (await net.list('enrolment', { teacher_id: teacherId })).filter((e) => e.passed_at);
  const out: { title: string; certificate_id: string }[] = [];
  for (const e of done) {
    const c = await net.get('course', e.ref_id);
    if (c) out.push({ title: c.title, certificate_id: e.certificate_id });
  }
  return out;
}
