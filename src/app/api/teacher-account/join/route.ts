/**
 * Open sign-up: any teacher can make a free account and profile, without an
 * application link or a fair. Nothing here is proof of anything: no
 * application is linked until they confirm their email or open a link, and
 * they confirm the email before they can post in the community.
 *   POST { name, email, phone, password, accept_terms: true }
 */
import { NextRequest } from 'next/server';
import { ApiError, meOf, sendVerification, signUpForFair } from '@/lib/teacherAccounts/service';
import { setTeacherCookie } from '@/lib/teacherAccounts/session';
import { json, limit, readBody, withStore } from '../_shared';

export async function POST(req: NextRequest) {
  return withStore(async (store) => {
    // Generous enough for a staff room or a training session sharing one connection.
    limit(req, 'join', 15, 60 * 60_000);
    const body = await readBody(req);
    // A field people never see: only bots fill it.
    if (typeof body.website === 'string' && body.website.trim()) throw new ApiError(400, 'Something went wrong. Please try again.');
    const teacher = await signUpForFair(store, body);
    // A confirmed email lets them reset a forgotten password and post in the community.
    await sendVerification(teacher).catch(() => undefined);
    const res = json({ account: await meOf(store, teacher) });
    setTeacherCookie(res, teacher);
    return res;
  });
}
