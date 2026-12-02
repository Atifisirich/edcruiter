import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { formatInr } from '@/lib/callBilling';
import { settleOnlinePayment, startOnlinePayment } from '@/lib/onlinePaymentService';
import { checkoutSignatureValid, razorpayEnv } from '@/lib/razorpay';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * The school admin paying through Razorpay.
 *   POST ?school_id=…   start: { kind: 'topup', minutes } | { kind: 'bill', bill_id }
 *   PUT  ?school_id=…   finish: the three values Checkout returns
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    const rl = checkRateLimit(req, 'online-pay', { max: 30, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Wait a while and try again.' }, { status: 429 });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const started = await startOnlinePayment(school, body.kind === 'bill' ? { kind: 'bill', bill_id: body.bill_id } : { kind: 'topup', minutes: body.minutes }, ctx.user.name);
    if (!started.ok) return NextResponse.json({ error: started.error }, { status: 400 });
    return NextResponse.json({
      key_id: razorpayEnv()!.keyId,
      order_id: started.order.id,
      amount: started.order.amount_paise,
      description: started.description,
      prefill: { name: school.primary_contact?.name ?? '', email: school.primary_contact?.email ?? '' },
    });
  } catch (error) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    console.error('Could not start an online payment:', error);
    return NextResponse.json({ error: 'Could not reach the payment service. Try again.' }, { status: 502 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    const body = await req.json().catch(() => ({}));
    const orderId = String(body.razorpay_order_id ?? '');
    const paymentId = String(body.razorpay_payment_id ?? '');
    const order = db.getOnlineOrder(orderId);
    if (!order || order.school_id !== ctx.schoolId) return NextResponse.json({ error: 'Payment order not found.' }, { status: 404 });
    if (!checkoutSignatureValid(order.id, paymentId, String(body.razorpay_signature ?? ''))) {
      return NextResponse.json({ error: 'The payment could not be verified.' }, { status: 400 });
    }
    const settled = await settleOnlinePayment(order.id, paymentId);
    if (!settled.ok) return NextResponse.json({ error: settled.error, pending: settled.pending === true }, { status: settled.pending ? 202 : 400 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'CALL_ONLINE_PAYMENT',
      resource: order.kind === 'topup' ? `${order.quote?.minutes} AI calling minutes` : 'AI calling bill',
      details: `${formatInr(order.amount_paise / 100)} paid through Razorpay, reference ${paymentId}.`,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    console.error('Could not confirm an online payment:', error);
    return NextResponse.json({ error: 'We could not confirm the payment yet. Do not pay again; refresh in a few minutes.', pending: true }, { status: 502 });
  }
}
