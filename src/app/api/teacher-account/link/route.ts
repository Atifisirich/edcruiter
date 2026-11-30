import { NextRequest } from 'next/server';
import { linkSessionApplication } from '@/lib/teacherAccounts/service';
import { candidateSessionOf } from '@/lib/teacherAccounts/session';
import { json, limit, requireTeacher, withStore } from '../_shared';

/** Takes no body: only the application whose link is open in this browser can be added. */
export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'link', 30, 15 * 60_000);
    const teacher = await requireTeacher(req, store);
    return json({ linked: await linkSessionApplication(store, teacher, candidateSessionOf(req)) });
  });
}
