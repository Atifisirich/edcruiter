import { NextRequest } from 'next/server';
import { takingApplications } from '@/lib/fairs/rules';
import { passOf } from '@/lib/fairs/checkin';
import { joinQueue, leaveQueue, reportSchool, sendMessage, teacherLive } from '@/lib/fairs/live';
import {
  apply, book, cancelBooking, claimPassPayment, onlineAvailable, publicFair, publicList, publicView, register, registrationOf, savePrefs, upiDetails,
} from '@/lib/fairs/service';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError, meOf, sendVerification, signUpForFair } from '@/lib/teacherAccounts/service';
import { setTeacherCookie, teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, OFF_MESSAGE, readBody, withFairs } from '../_shared';

/**
 * The public fair pages.
 *   GET             fairs that are open
 *   GET  ?slug=…    one fair, with the signed-in teacher's own applications
 *   GET  ?slug=…&part=pass   the teacher's check-in code for the QR pass
 *   GET  ?slug=…&part=live   fair day: open desks, the teacher's queues and messages
 *   POST ?slug=…    { action: 'signup' | 'register' | 'prefs' | 'apply' | 'book' | 'cancel' | 'claim_pass'
 *                    | 'queue' | 'leave_queue' | 'message' | 'report' }
 */
function teachersOrOff() {
  const teachers = getTeacherStore();
  if (!teachers) throw new ApiError(503, OFF_MESSAGE);
  return teachers;
}

export async function GET(req: NextRequest) {
  return withFairs(async (store) => {
    const params = new URL(req.url).searchParams;
    const slug = params.get('slug');
    if (!slug) return json({ fairs: await publicList(store) });
    const fair = await publicFair(store, slug);
    const teachers = teachersOrOff();
    const teacher = await teacherFromRequest(req, teachers);
    if (params.get('part') === 'pass') {
      if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
      return json(await passOf(store, fair, teacher.id));
    }
    if (params.get('part') === 'live') {
      if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
      await registrationOf(store, fair, teacher.id);
      return json(await teacherLive(store, fair, teacher.id));
    }
    return json({
      ...(await publicView(store, fair, teacher?.id ?? null)),
      account: teacher ? await meOf(teachers, teacher) : null,
      pay_to: teacher && fair.pass_price_inr ? upiDetails() : null,
      online: onlineAvailable(),
    });
  });
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    // Generous, because a staff room may share one connection.
    if (!checkRateLimit(req, 'fair-public', { max: 120, windowMs: 15 * 60_000 }).allowed) {
      throw new ApiError(429, 'Too many tries. Please wait a while and try again.');
    }
    const fair = await publicFair(store, new URL(req.url).searchParams.get('slug'));
    const teachers = teachersOrOff();
    const body = await readBody(req);

    if (body.action === 'signup') {
      if (!takingApplications(fair, new Date())) throw new ApiError(400, 'This fair is not taking registrations.');
      const created = await signUpForFair(teachers, body);
      // A confirmed email is what lets them reset a forgotten password.
      await sendVerification(created).catch(() => undefined);
      const res = json({ ok: true });
      setTeacherCookie(res, created);
      return res;
    }

    const teacher = await teacherFromRequest(req, teachers);
    if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
    if (body.action === 'register') await register(store, fair, teacher.id, body);
    else if (body.action === 'apply') await apply(store, teachers, fair, teacher.id, body.booth_id, body.vacancy_id);
    else if (body.action === 'book') await book(store, fair, teacher.id, body.booth_id, body.starts_at);
    else if (body.action === 'cancel') await cancelBooking(store, teacher.id, body.booking_id);
    else if (body.action === 'claim_pass') await claimPassPayment(store, fair, teacher.id, body.utr);
    else if (body.action === 'prefs') await savePrefs(store, fair, teacher.id, body);
    else if (body.action === 'queue') await joinQueue(store, fair, teacher.id, body.booth_id);
    else if (body.action === 'leave_queue') await leaveQueue(store, teacher.id, body.booth_id);
    else if (body.action === 'message') await sendMessage(store, fair, 'teacher', teacher.id, body.booth_id, null, body.text);
    else if (body.action === 'report') await reportSchool(store, fair, teacher.id, body.booth_id, body.reason);
    else throw new ApiError(400, 'Unknown action.');
    return json({ ok: true });
  });
}
