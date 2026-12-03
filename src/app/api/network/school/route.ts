/**
 * A school's public page, written by its admin.
 *   GET ?school_id=…   what the editor needs, and the open jobs it will show
 *   PUT ?school_id=…   { tagline, about, website, why_join[], photos[], salary_note }
 */
import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { saveSchoolPage, schoolView } from '@/lib/network/schools';
import { json, readBody, withNetwork } from '../_shared';

const schoolOf = (req: NextRequest, write: boolean) =>
  requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN', 'HR'], managementView: !write });

export async function GET(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    const ctx = await schoolOf(req, false);
    const page = await net.get('school_page', ctx.schoolId);
    return json({ page, view: await schoolView(net, ctx.schoolId) });
  });
}

export async function PUT(req: NextRequest) {
  return withNetwork(async ({ net }) => {
    const ctx = await schoolOf(req, true);
    const page = await saveSchoolPage(net, ctx.schoolId, await readBody(req));
    return json({ page, view: await schoolView(net, ctx.schoolId) });
  });
}
