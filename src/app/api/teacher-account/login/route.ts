import { NextRequest } from 'next/server';
import { logIn, meOf } from '@/lib/teacherAccounts/service';
import { setTeacherCookie } from '@/lib/teacherAccounts/session';
import { json, limit, readBody, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'login', 30, 15 * 60_000);
    const teacher = await logIn(store, await readBody(req));
    const res = json({ account: await meOf(store, teacher) });
    setTeacherCookie(res, teacher);
    return res;
  });
}
