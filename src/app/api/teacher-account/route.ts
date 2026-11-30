import { NextRequest } from 'next/server';
import { claimFor, deleteAccount, meOf, ownsSessionApplication } from '@/lib/teacherAccounts/service';
import { candidateSessionOf, clearCandidateCookie, clearTeacherCookie, teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, limit, readBody, requireTeacher, withStore } from './_shared';

/** Who is signed in, and whose application this browser has open. */
export async function GET(req: NextRequest) {
  try {
    if (!getTeacherStore()) return json({ enabled: false });
  } catch {
    return json({ enabled: false });
  }
  return withStore(async (store) => {
    const teacher = await teacherFromRequest(req, store);
    return json({
      enabled: true,
      account: teacher ? await meOf(store, teacher) : null,
      claim: await claimFor(store, candidateSessionOf(req)),
    });
  });
}

/** Deletes the account. The schools' own application records stay as they are. */
export async function DELETE(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'delete', 20, 60 * 60_000);
    const teacher = await requireTeacher(req, store);
    const body = await readBody(req);
    const ownsOpen = await ownsSessionApplication(store, teacher, candidateSessionOf(req));
    await deleteAccount(store, teacher, body.password);
    const res = json({ ok: true });
    clearTeacherCookie(res);
    if (ownsOpen) clearCandidateCookie(res);
    return res;
  });
}
