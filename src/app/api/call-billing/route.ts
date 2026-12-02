import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess, requireStaff } from '@/lib/auth';
import { formatInr, parseBillingInput, planLabel } from '@/lib/callBilling';
import { billingSummary, billPastCalls, claimPayment, markBill, rejectClaim, setBilling } from '@/lib/callBillingService';
import { reminderFor, sendReminder } from '@/lib/callReminderService';
import { onlinePayments } from '@/lib/onlinePaymentService';
import { minutesLeft, payTo, platformBilling } from '@/lib/callTopupService';
import { pricePerMinuteOf, sarvamEnv } from '@/lib/screeningCall';
import { ensureRetrySweeper } from '@/lib/screeningCallService';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * What a school owes for AI phone calls.
 *   GET   ?school_id=…          the school admin's spend dashboard
 *   GET   ?school_id=…&alert=1  just the payment reminder, for the dashboard notice
 *   GET                         platform owner: every school at a glance
 *   POST  ?school_id=…          the school admin: "I have paid this bill" { bill_id, utr }
 *   PUT   ?school_id=…          platform owner: price per minute and billing cycle
 *   PATCH ?school_id=…          platform owner: { bill_id, paid, note } | { bill_id, reject_claim, note }
 *                               | { remind: true, message } | { bill_past_calls: true }
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const schoolId = url.searchParams.get('school_id');
    ensureRetrySweeper();
    if (!schoolId) {
      await requireStaff({ anyOf: ['SUPER_ADMIN'] });
      const schools = db.getSchools().map((s) => {
        const { charges: _charges, ...summary } = billingSummary(s.id);
        return {
          id: s.id, name: s.name, minutes_left: minutesLeft(s.id), price_per_min_inr: pricePerMinuteOf(s),
          custom_price: s.screening_call_price_per_min_inr !== undefined, reminded_at: s.payment_reminder?.sent_at ?? null, ...summary,
        };
      });
      return NextResponse.json({ schools, gst: platformBilling().gst });
    }
    const ctx = await requireSchoolAccess(schoolId, { anyOf: ['SCHOOL_ADMIN'], managementView: true });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    if (url.searchParams.get('alert')) return NextResponse.json({ reminder: reminderFor(school.id) });
    // Calls the platform has not chosen to bill are not something the school owes.
    const { unbilled_free: _free, ...summary } = billingSummary(school.id);
    return NextResponse.json({
      school_name: school.name,
      price_per_min_inr: pricePerMinuteOf(school),
      mode: sarvamEnv() ? 'live' : 'demo',
      pay_to: payTo(),
      online: onlinePayments(),
      gst: platformBilling().gst,
      ...summary,
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the call spend.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], capability: 'billing' });
    const rl = checkRateLimit(req, 'call-bill-paid', { max: 20, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many tries. Wait a while and try again.' }, { status: 429 });
    if (!payTo()) return NextResponse.json({ error: 'Payments are not set up yet. Contact Edcruiter.' }, { status: 409 });
    const body = await req.json().catch(() => ({}));
    const result = claimPayment(ctx.schoolId, String(body.bill_id ?? ''), { utr: body.utr, by: ctx.user.name });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'CALL_BILL_PAYMENT_SENT',
      resource: `Bill: ${result.bill.number}`,
      details: `Payment reference ${result.bill.claim?.utr} sent for checking.`,
    });
    return NextResponse.json({ bill: result.bill });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send the payment details.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'));
    const parsed = parseBillingInput(await req.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const updated = setBilling(ctx.schoolId, parsed.price, parsed.plan, parsed.mode);
    if (!updated) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: 'CALL_BILLING_UPDATED',
      resource: `School: ${updated.name}`,
      details: `AI calls are ${formatInr(parsed.price)} per minute, ${parsed.mode === 'prepaid' ? 'paid in advance by top-up' : `billed ${planLabel(parsed.plan)}`}.`,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the billing.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const ctx = await requireSchoolAccess(new URL(req.url).searchParams.get('school_id'));
    const body = await req.json().catch(() => ({}));
    const note = typeof body.note === 'string' ? body.note : '';

    if (body.remind === true) {
      const sent = await sendReminder(ctx.schoolId, typeof body.message === 'string' ? body.message : '', ctx.user.name);
      if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: 400 });
      auditAsStaff(ctx, ctx.schoolId, { action: 'CALL_PAYMENT_REMINDER_SENT', resource: 'AI calling', details: `Payment reminder sent, ${sent.emailed} email(s).` });
      return NextResponse.json({ emailed: sent.emailed });
    }

    if (body.bill_past_calls === true) {
      const bill = billPastCalls(ctx.schoolId);
      if (!bill) return NextResponse.json({ error: 'There are no earlier calls to bill.' }, { status: 400 });
      auditAsStaff(ctx, ctx.schoolId, { action: 'CALL_PAST_CALLS_BILLED', resource: `Bill: ${bill.number}`, details: `${bill.calls} earlier calls, ${formatInr(bill.amount_inr)}.` });
      return NextResponse.json({ bill });
    }

    if (typeof body.bill_id !== 'string') return NextResponse.json({ error: 'bill_id is required.' }, { status: 400 });

    if (body.reject_claim === true) {
      const bill = rejectClaim(ctx.schoolId, body.bill_id, note);
      if (!bill) return NextResponse.json({ error: 'There is no payment to reject.' }, { status: 400 });
      auditAsStaff(ctx, ctx.schoolId, { action: 'CALL_BILL_PAYMENT_REJECTED', resource: `Bill: ${bill.number}`, details: bill.claim_rejected ?? '' });
      return NextResponse.json({ bill });
    }

    if (typeof body.paid !== 'boolean') return NextResponse.json({ error: 'paid is required.' }, { status: 400 });
    const bill = markBill(ctx.schoolId, body.bill_id, body.paid, note);
    if (!bill) return NextResponse.json({ error: 'Bill not found.' }, { status: 404 });
    auditAsStaff(ctx, ctx.schoolId, {
      action: body.paid ? 'CALL_BILL_PAID' : 'CALL_BILL_REOPENED',
      resource: `Bill: ${bill.number}`,
      details: `${formatInr(bill.amount_inr)} marked ${body.paid ? 'paid' : 'unpaid'}.`,
    });
    return NextResponse.json({ bill });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not update the bill.' }, { status: 500 });
  }
}
