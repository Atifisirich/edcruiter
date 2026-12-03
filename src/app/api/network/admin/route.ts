/**
 * The super admin's network controls.
 *   GET    reports, blocked teachers, school invite limits, counts, and every course
 *   POST   { action: 'close_report', id, hide, note } | { action: 'hide' | 'unhide', target, id }
 *          | { action: 'block' | 'unblock', teacher_id, reason } | { action: 'quota', school_id, invites_per_month }
 *          | { action: 'save_course', course } | { action: 'delete_course', slug }
 */
import { NextRequest } from 'next/server';
import { requireStaff } from '@/lib/auth';
import { allCourses, deleteCourse, saveCourse } from '@/lib/network/courses';
import { closeReport, moderationView, setBlock, setHidden } from '@/lib/network/moderation';
import { setQuota } from '@/lib/network/talent';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, readBody, withNetwork, type Stores } from '../_shared';

const view = async (s: Stores) => ({ ...(await moderationView(s.net, s.teachers, s.pages)), courses: await allCourses(s.net) });

export async function GET() {
  return withNetwork(async (s) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    return json(await view(s));
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async (s) => {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const body = await readBody(req);
    switch (body.action) {
      case 'close_report': await closeReport(s.net, s.pages, body.id, body.hide === true, body.note); break;
      case 'hide':
      case 'unhide': await setHidden(s.net, s.pages, body.target, body.id, body.action === 'hide'); break;
      case 'block':
      case 'unblock': await setBlock(s.net, s.teachers, body.teacher_id, body.action === 'block', body.reason); break;
      case 'quota': await setQuota(s.net, body.school_id, body.invites_per_month); break;
      case 'save_course': await saveCourse(s.net, (body.course ?? {}) as Record<string, unknown>); break;
      case 'delete_course': await deleteCourse(s.net, body.slug); break;
      default: throw new ApiError(400, 'Unknown action.');
    }
    return json(await view(s));
  });
}
