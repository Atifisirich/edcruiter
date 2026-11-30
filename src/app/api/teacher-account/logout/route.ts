import { NextRequest } from 'next/server';
import { ownsSessionApplication } from '@/lib/teacherAccounts/service';
import { candidateSessionOf, clearCandidateCookie, clearTeacherCookie, teacherFromRequest } from '@/lib/teacherAccounts/session';
import { json, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    // On a shared computer the next person must not find this teacher's application still open.
    // When the database cannot say whose it is, it is closed anyway.
    const session = candidateSessionOf(req);
    const ownsOpen = await teacherFromRequest(req, store)
      .then((teacher) => (teacher ? ownsSessionApplication(store, teacher, session) : false))
      .catch(() => true);
    const res = json({ ok: true });
    clearTeacherCookie(res);
    if (ownsOpen) clearCandidateCookie(res);
    return res;
  });
}
