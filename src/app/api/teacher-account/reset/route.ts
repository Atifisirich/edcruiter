import { NextRequest } from 'next/server';
import { resetPassword } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'reset', 20, 60 * 60_000);
    const { token, password } = await readBody(req);
    await resetPassword(store, token, password);
    return json({ ok: true });
  });
}
