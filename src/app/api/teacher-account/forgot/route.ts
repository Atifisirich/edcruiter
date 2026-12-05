import { NextRequest } from 'next/server';
import { after } from '@/lib/background';
import { sendResetLink } from '@/lib/teacherAccounts/service';
import { json, limit, readBody, withStore } from '../_shared';

/** The answer and its timing are the same whether or not there is an account: the work happens afterwards. */
export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'forgot', 10, 60 * 60_000);
    const { identifier } = await readBody(req);
    after(() =>
      sendResetLink(store, identifier).catch((e) => {
        console.error('[teacher-account] Reset email failed:', e instanceof Error ? e.message : 'unknown error');
      })
    );
    return json({ ok: true });
  });
}
