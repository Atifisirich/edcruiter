import { NextRequest } from 'next/server';
import { applicationsOf } from '@/lib/teacherAccounts/service';
import { json, requireTeacher, withStore } from '../_shared';

export async function GET(req: NextRequest) {
  return withStore(async (store) => {
    const teacher = await requireTeacher(req, store);
    return json({ applications: await applicationsOf(store, teacher) });
  });
}
