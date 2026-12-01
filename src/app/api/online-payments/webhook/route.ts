import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { settleOnlinePayment } from '@/lib/onlinePaymentService';
import { webhookSignatureValid } from '@/lib/razorpay';

/**
 * Razorpay tells us about a payment, so it counts even if the school's browser
 * closed. No sign-in: the signature is the proof. The account may serve other
 * websites too, so payments for orders that are not ours are acknowledged and
 * ignored. A 5xx makes Razorpay send it again.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!webhookSignatureValid(raw, req.headers.get('x-razorpay-signature') ?? '')) {
    return NextResponse.json({ error: 'Bad signature.' }, { status: 401 });
  }
  try {
    const event = JSON.parse(raw);
    const payment = event?.payload?.payment?.entity;
    if (['payment.captured', 'order.paid'].includes(event?.event) && typeof payment?.id === 'string' && db.getOnlineOrder(String(payment.order_id))) {
      const settled = await settleOnlinePayment(String(payment.order_id), payment.id);
      if (!settled.ok && settled.pending) return NextResponse.json({ error: 'Not complete yet.' }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Razorpay webhook failed:', error);
    return NextResponse.json({ error: 'Try again.' }, { status: 500 });
  }
}
