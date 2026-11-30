import { NextRequest } from 'next/server';
import { meOf, signUp } from '@/lib/teacherAccounts/service';
import { candidateSessionOf, setTeacherCookie } from '@/lib/teacherAccounts/session';
import { json, limit, readBody, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    // Generous enough for a staff room sharing one connection.
    limit(req, 'signup', 20, 60 * 60_000);
    const teacher = await signUp(store, candidateSessionOf(req), await readBody(req));
    const res = json({ account: await meOf(store, teacher) });
    setTeacherCookie(res, teacher);
    return res;
  });
}
