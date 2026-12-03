/**
 * Training courses.
 *   GET   the published courses (with progress when signed in) | ?slug=… one course, without the answers
 *   POST  { slug, action: 'lesson', lesson_id, done } | { slug, action: 'quiz', answers: number[] }
 */
import { NextRequest } from 'next/server';
import { courseList, courseView, markLesson, submitQuiz } from '@/lib/network/courses';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers }) => {
    const teacher = await teacherFromRequest(req, teachers);
    const slug = new URL(req.url).searchParams.get('slug');
    if (slug) return json(await courseView(net, slug, teacher?.id ?? null));
    return json({ courses: await courseList(net, teacher?.id ?? null), signed_in: !!teacher });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers }) => {
    const teacher = await requireTeacher(req, teachers);
    const body = await readBody(req);
    if (body.action === 'lesson') {
      limit(req, 'lesson', 200, 60 * 60_000);
      await markLesson(net, teacher, body.slug, body.lesson_id, body.done !== false);
      return json(await courseView(net, body.slug, teacher.id));
    }
    if (body.action === 'quiz') {
      limit(req, 'quiz', 20, 60 * 60_000);
      const result = await submitQuiz(net, teacher, body.slug, body.answers);
      return json({ result, course: await courseView(net, body.slug, teacher.id) });
    }
    throw new ApiError(400, 'Unknown action.');
  });
}
