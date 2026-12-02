import { NextRequest } from 'next/server';
import { requireSchoolAccess } from '@/lib/auth';
import { db } from '@/lib/db';
import { fairById, settleFairPayment, startBoothPayment } from '@/lib/fairs/service';
import { checkoutSignatureValid } from '@/lib/razorpay';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError } from '@/lib/teacherAccounts/service';
import { json, readBody, withFairs } from '../../_shared';

/**
 * A school paying for its booth through Razorpay.
 *   POST ?school_id=…   { id }  start
 *   PUT  ?school_id=…   finish: the three values Checkout returns
 */
export async function POST(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    if (!checkRateLimit(req, 'fair-pay', { max: 30, windowMs: 60 * 60_000 }).allowed) throw new ApiError(429, 'Too many tries. Wait a while and try again.');
    const record = db.getSchoolById(ctx.schoolId);
    if (!record || record.status === 'suspended') throw new ApiError(403, 'This school cannot buy a booth. Contact Edcruiter.');
    const body = await readBody(req);
    const started = await startBoothPayment(store, await fairById(store, body.id), ctx.schoolId);
    return json({ ...started, prefill: { name: record.primary_contact?.name ?? '', email: record.primary_contact?.email ?? '' } });
  });
}

export async function PUT(req: NextRequest) {
  return withFairs(async (store) => {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    const body = await readBody(req);
    const orderId = String(body.razorpay_order_id ?? '');
    const paymentId = String(body.razorpay_payment_id ?? '');
    const order = await store.get('order', orderId);
    if (!order || order.school_id !== ctx.schoolId) throw new ApiError(404, 'Payment order not found.');
    if (!checkoutSignatureValid(order.id, paymentId, String(body.razorpay_signature ?? ''))) throw new ApiError(400, 'The payment could not be verified.');
    const { pending } = await settleFairPayment(store, order.id, paymentId);
    return pending ? json({ error: 'The payment is not complete yet. Do not pay again.' }, 202) : json({ ok: true });
  });
}
