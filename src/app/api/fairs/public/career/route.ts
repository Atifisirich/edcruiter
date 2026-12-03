import { NextRequest } from 'next/server';
import { careerView, certificate, cvFeedback, startPractice, startTest, submitPractice, submitTest } from '@/lib/fairs/career';
import { publicFair } from '@/lib/fairs/service';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError } from '@/lib/teacherAccounts/service';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, OFF_MESSAGE, readBody, withFairs } from '../../_shared';

/**
 * The career pass tools, for teachers who paid for it.
 *   GET  ?slug=…[&part=certificate]
 *   POST ?slug=…  { action: 'practice_start' | 'practice_submit' (answers) | 'test_start' (subject) | 'test_submit' (answers) | 'cv' (pdf, base64) }
 */
async function who(req: NextRequest) {
  const teachers = getTeacherStore();
  if (!teachers) throw new ApiError(503, OFF_MESSAGE);
  const teacher = await teacherFromRequest(req, teachers);
  if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
  return { teacher, profile: await teachers.getProfile(teacher.id) };
}

export async function GET(req: NextRequest) {
  return withFairs(async (store) => {
    const params = new URL(req.url).searchParams;
    const fair = await publicFair(store, params.get('slug'));
    const { teacher, profile } = await who(req);
    if (params.get('part') === 'certificate') return json(await certificate(store, fair, teacher.id, teacher.name));
    return json(await careerView(store, fair, teacher.id, profile));
  });
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    // Each of these can call the AI, which costs money.
    if (!checkRateLimit(req, 'fair-career', { max: 40, windowMs: 60 * 60_000 }).allowed) throw new ApiError(429, 'Too many tries. Wait a while and try again.');
    const fair = await publicFair(store, new URL(req.url).searchParams.get('slug'));
    const { teacher, profile } = await who(req);
    const body = await readBody(req);
    if (body.action === 'practice_start') return json({ questions: await startPractice(store, fair, teacher.id, profile) });
    if (body.action === 'practice_submit') return json({ round: await submitPractice(store, fair, teacher.id, body.answers) });
    if (body.action === 'test_start') {
      await startTest(store, fair, teacher.id, profile, body.subject);
      return json({ ok: true });
    }
    if (body.action === 'test_submit') return json({ score: await submitTest(store, fair, teacher.id, body.answers) });
    if (body.action === 'cv') return json({ review: await cvFeedback(store, fair, teacher.id, profile, body.pdf) });
    throw new ApiError(400, 'Unknown action.');
  });
}
