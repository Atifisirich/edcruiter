import { NextRequest } from 'next/server';
import { publicFair, settleFairPayment, startPassPayment } from '@/lib/fairs/service';
import { checkoutSignatureValid } from '@/lib/razorpay';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError } from '@/lib/teacherAccounts/service';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import { json, readBody, withFairs } from '../../_shared';

/**
 * A teacher paying for the optional pass through Razorpay.
 *   POST   { slug }  start
 *   PUT    finish: the three values Checkout returns
 */
async function signedIn(req: NextRequest) {
  const teachers = getTeacherStore();
  const teacher = teachers ? await teacherFromRequest(req, teachers) : null;
  if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
  return teacher;
}

export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    if (!checkRateLimit(req, 'fair-pass-pay', { max: 20, windowMs: 60 * 60_000 }).allowed) throw new ApiError(429, 'Too many tries. Wait a while and try again.');
    const teacher = await signedIn(req);
    const body = await readBody(req);
    const started = await startPassPayment(store, await publicFair(store, body.slug), teacher.id);
    return json({ ...started, prefill: { name: teacher.name, email: teacher.email ?? '', contact: teacher.phone ?? '' } });
  });
}

export async function PUT(req: NextRequest) {
  return withFairs(async (store) => {
    const teacher = await signedIn(req);
    const body = await readBody(req);
    const orderId = String(body.razorpay_order_id ?? '');
    const paymentId = String(body.razorpay_payment_id ?? '');
    const order = await store.get('order', orderId);
    if (!order || order.teacher_id !== teacher.id) throw new ApiError(404, 'Payment order not found.');
    if (!checkoutSignatureValid(order.id, paymentId, String(body.razorpay_signature ?? ''))) throw new ApiError(400, 'The payment could not be verified.');
    const { pending } = await settleFairPayment(store, order.id, paymentId);
    return pending ? json({ error: 'The payment is not complete yet. Do not pay again.' }, 202) : json({ ok: true });
  });
}
