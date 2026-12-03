/**
 * Schools finding teachers all year.
 *   GET  ?school_id=…&q=&subject=&city=&grade=&board=&open_to_work=true   teachers who let schools see their page
 *   POST ?school_id=…  { handle, vacancy_id?, message? }   invite one; counts against the month's invitations
 */
import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { db } from '@/lib/db';
import { HIRING_TEAM } from '@/lib/permissions';
import { inviteTalent, quotaOf, searchTalent } from '@/lib/network/talent';
import { ApiError } from '@/lib/teacherAccounts/service';
import { appUrlOf, json, limit, readBody, withNetwork } from '../_shared';

async function schoolOf(req: NextRequest) {
  const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: HIRING_TEAM });
  const school = db.getSchoolById(ctx.schoolId);
  if (!school) throw new ApiError(404, 'School not found.');
  if (school.status === 'suspended') throw new ApiError(403, 'This school is suspended. Contact Edcruiter.');
  return ctx;
}

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    limit(req, 'talent', 120, 15 * 60_000);
    const ctx = await schoolOf(req);
    const p = new URL(req.url).searchParams;
    const result = await searchTalent(pages, teachers, net, ctx.schoolId, {
      q: p.get('q'), subject: p.get('subject'), city: p.get('city'), grade: p.get('grade'), board: p.get('board'), open_to_work: p.get('open_to_work'),
    });
    const vacancies = db.getPublicJobs().filter((j) => j.school_id === ctx.schoolId).map((j) => ({ id: j.id, title: j.title }));
    return json({ ...result, vacancies });
  });
}

export async function POST(req: NextRequest) {
  return withNetwork(async ({ net, teachers, pages }) => {
    limit(req, 'talent-invite', 60, 60 * 60_000);
    const ctx = await schoolOf(req);
    const body = await readBody(req);
    await inviteTalent(pages, teachers, net, ctx.schoolId, body.handle, body.vacancy_id, body.message, appUrlOf(req));
    return json({ ok: true, quota: await quotaOf(net, ctx.schoolId) });
  });
}
