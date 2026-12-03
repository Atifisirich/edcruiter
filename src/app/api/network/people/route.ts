/**
 * Endorsements and recommendations on a teacher's page.
 *   GET   ?handle=…   what people say about them, and what the signed-in teacher already did
 *   POST  { action: 'endorse', handle, skill, on } | { action: 'recommend', handle, relationship, text }
 *         | { action: 'report', target, id, reason }
 */
import { NextRequest } from 'next/server';
import { endorse, peopleSay, recommend, report } from '@/lib/network/community';
import { connectionCount, connectionState } from '@/lib/network/connections';
import { getStaffContext } from '@/lib/auth';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withNetwork } from '../_shared';

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const handle = new URL(req.url).searchParams.get('handle') ?? '';
    const page = /^[a-z0-9-]{3,40}$/i.test(handle) ? await pages.byHandle(handle.toLowerCase()) : null;
    if (!page || page.visibility === 'hidden') throw new ApiError(404, 'Teacher not found.');
    const viewer = await teacherFromRequest(req, teachers);
    if (page.visibility === 'schools' && !viewer && !(await getStaffContext())) throw new ApiError(404, 'Teacher not found.');
    return json({
      ...(await peopleSay(net, teachers, pages, page.teacher_id, viewer?.id ?? null)),
      signed_in: !!viewer,
      own: viewer?.id === page.teacher_id,
      connection: viewer ? await connectionState(net, viewer.id, page.teacher_id) : 'none',
      connections: await connectionCount(net, page.teacher_id),
      verified: !!viewer?.email_verified_at,
      skills: page.skills,
    });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    const body = await readBody(req);
    if (body.action === 'report') {
      limit(req, 'report', 20, 60 * 60_000);
      const viewer = await teacherFromRequest(req, teachers);
      const staff = viewer ? null : await getStaffContext();
      if (!viewer && !staff) throw new ApiError(401, 'Sign in to report.');
      await report(net, pages, { teacherId: viewer?.id ?? '', schoolId: staff?.schoolId ?? '' }, body);
      return json({ ok: true });
    }
    const teacher = await requireTeacher(req, teachers);
    if (body.action === 'endorse') {
      limit(req, 'endorse', 100, 60 * 60_000);
      await endorse(net, pages, teacher, body.handle, body.skill, body.on !== false);
      return json({ ok: true });
    }
    if (body.action === 'recommend') {
      limit(req, 'recommend', 10, 24 * 60 * 60_000);
      await recommend(net, pages, teacher, body);
      return json({ ok: true });
    }
    throw new ApiError(400, 'Unknown action.');
  });
}
