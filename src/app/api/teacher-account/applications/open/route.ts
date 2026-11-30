import { NextRequest } from 'next/server';
import { applicationToOpen } from '@/lib/teacherAccounts/service';
import { setCandidateCookie } from '@/lib/teacherAccounts/session';
import { json, limit, readBody, requireTeacher, withStore } from '../../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'open', 60, 15 * 60_000);
    const teacher = await requireTeacher(req, store);
    const candidate = await applicationToOpen(store, teacher, (await readBody(req)).candidate_id);
    const res = json({ url: `/candidate/${candidate.id}` });
    setCandidateCookie(res, candidate);
    return res;
  });
}
