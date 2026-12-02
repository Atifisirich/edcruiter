import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { settleFairPayment } from '@/lib/fairs/service';
import { getFairStore } from '@/lib/fairs/store';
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
    if (['payment.captured', 'order.paid'].includes(event?.event) && typeof payment?.id === 'string') {
      const orderId = String(payment.order_id);
      let pending = false;
      if (db.getOnlineOrder(orderId)) {
        const settled = await settleOnlinePayment(orderId, payment.id);
        pending = !settled.ok && settled.pending === true;
      } else {
        // Hiring fair booths and teacher passes are kept apart from school bills.
        const fairs = getFairStore();
        if (fairs && (await fairs.get('order', orderId))) pending = (await settleFairPayment(fairs, orderId, payment.id)).pending;
      }
      if (pending) return NextResponse.json({ error: 'Not complete yet.' }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Razorpay webhook failed:', error);
    return NextResponse.json({ error: 'Try again.' }, { status: 500 });
  }
}
