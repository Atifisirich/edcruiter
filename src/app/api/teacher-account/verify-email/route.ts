import { NextRequest, NextResponse } from 'next/server';
import { appOrigin } from '@/lib/googleOAuth';
import { sendVerification, verifyEmail } from '@/lib/teacherAccounts/service';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { json, limit, requireTeacher, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'verify-send', 10, 60 * 60_000);
    const teacher = await requireTeacher(req, store);
    return json({ sent: await sendVerification(teacher) });
  });
}

/**
 * The link in the email. Lands on the account page with ?verified=1, with
 * ?verified=signin when this browser is not signed in to that account (nothing
 * is changed; sign in and open the link again), or ?verified=0 for a bad link.
 */
export async function GET(req: NextRequest) {
  return withStore(async (store) => {
    limit(req, 'verify', 30, 15 * 60_000);
    const teacher = await teacherFromRequest(req, store);
    const result = await verifyEmail(store, teacher, req.nextUrl.searchParams.get('token') ?? undefined);
    const flag = result === 'verified' ? '1' : result === 'signin' ? 'signin' : '0';
    return NextResponse.redirect(`${appOrigin()}/teacher/account?verified=${flag}`);
  });
}
