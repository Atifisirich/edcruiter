import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess, requireStaff } from '@/lib/auth';
import { formatInr } from '@/lib/callBilling';
import { canTakePayments, quote } from '@/lib/callTopups';
import { decideTopup, grantMinutes, minutesLeft, newestFirst, platformBilling, requestTopup } from '@/lib/callTopupService';
import { pricePerMinuteOf, STANDARD_PRICE_PER_MINUTE_INR } from '@/lib/screeningCall';
import { checkRateLimit } from '@/lib/rateLimit';
import { onlinePayments, paymentsToRefund } from '@/lib/onlinePaymentService';
import { owedBeforeTopup, PAY_BILLS_FIRST } from '@/lib/callBillingService';

/**
 * Prepaid AI calling minutes.
 *   GET   ?school_id=…   the school admin: balance, packs, how to pay, history
 *   GET                  platform owner: every top-up waiting for confirmation, and all history
 *   POST  ?school_id=…   the school admin: "I have paid for this pack" { minutes, utr }
 *   PATCH ?school_id=…   platform owner: { id, approve, note } or { grant_minutes, note }
 */
export async function GET(req: NextRequest) {
  try {
    const schoolId = new URL(req.url).searchParams.get('school_id');
    if (!schoolId) {
      await requireStaff({ anyOf: ['SUPER_ADMIN'] });
      return NextResponse.json({ topups: newestFirst(db.getCallTopups()), refunds: paymentsToRefund() });
    }
    const ctx = await requireSchoolAccess(schoolId, { anyOf: ['SCHOOL_ADMIN'], managementView: true });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    const settings = platformBilling();
    const rate = pricePerMinuteOf(school);
    const open = canTakePayments(settings);
    return NextResponse.json({
      prepaid: school.call_payment_mode === 'prepaid',
      minutes_left: minutesLeft(school.id),
      rate_inr: rate,
      list_rate_inr: STANDARD_PRICE_PER_MINUTE_INR,
      gst: settings.gst,
      packs: settings.packs.map((m) => quote(m, rate, settings.gst)),
      pay_to: open ? { business_name: settings.business_name, upi_id: settings.upi_id, qr_image: settings.qr_image ?? null } : null,
      topups: newestFirst(db.getCallTopups(school.id)),
      online: onlinePayments(),
      owed: owedBeforeTopup(school.id),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the top-ups.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    const rl = checkRateLimit(req, 'call-topup', { max: 20, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Wait a while and try again.' }, { status: 429 });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    if (!canTakePayments(platformBilling())) return NextResponse.json({ error: 'Payments are not set up yet. Contact Edcruiter.' }, { status: 409 });
    const body = await req.json().catch(() => ({}));
    if (owedBeforeTopup(school.id)) return NextResponse.json({ error: PAY_BILLS_FIRST }, { status: 409 });
    const result = requestTopup(school, { minutes: body.minutes, utr: body.utr, by: ctx.user.name });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'CALL_TOPUP_REQUESTED',
      resource: `School: ${school.name}`,
      details: `${result.topup.minutes} minutes, ${formatInr(result.topup.total_inr)}, reference ${result.topup.utr}.`,
    });
    return NextResponse.json({ topup: result.topup });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send the payment details.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'));
    const body = await req.json().catch(() => ({}));
    const note = typeof body.note === 'string' ? body.note : '';
    const result = body.grant_minutes !== undefined
      ? grantMinutes(ctx.schoolId, body.grant_minutes, note, ctx.user.name)
      : typeof body.id === 'string' && typeof body.approve === 'boolean'
        ? decideTopup(ctx.schoolId, body.id, body.approve, note)
        : { ok: false as const, error: 'id and approve are required.' };
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    const t = result.topup;
    auditAsStaff(ctx, ctx.schoolId, {
      action: t.status === 'paid' ? 'CALL_TOPUP_APPROVED' : 'CALL_TOPUP_REJECTED',
      resource: t.invoice_no ? `Invoice: ${t.invoice_no}` : 'AI calling minutes',
      details: `${t.minutes} minutes${t.total_inr ? `, ${formatInr(t.total_inr)}` : ''}${t.note ? ` (${t.note})` : ''}.`,
    });
    return NextResponse.json({ topup: t });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not update the top-up.' }, { status: 500 });
  }
}
