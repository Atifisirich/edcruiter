import { NextRequest } from 'next/server';
import { saveProfile } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, requireTeacher, withStore } from '../_shared';

export async function PUT(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'profile', 60, 15 * 60_000);
    const teacher = await requireTeacher(req, store);
    return json({ profile: await saveProfile(store, teacher, await readBody(req)) });
  });
}
