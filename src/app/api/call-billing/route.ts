import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { auditAsStaff, authErrorResponse, requireSchoolAccess, requireStaff } from '@/lib/auth';
import { formatInr, parseBillingInput, planLabel } from '@/lib/callBilling';
import { billingSummary, markBill, setBilling } from '@/lib/callBillingService';
import { minutesLeft } from '@/lib/callTopupService';
import { pricePerMinuteOf, sarvamEnv } from '@/lib/screeningCall';
import { ensureRetrySweeper } from '@/lib/screeningCallService';

/**
 * What a school owes for AI phone calls.
 *   GET   ?school_id=…   the school admin's spend dashboard
 *   GET                  platform owner: every school at a glance
 *   PUT   ?school_id=…   platform owner: price per minute and billing cycle
 *   PATCH ?school_id=…   platform owner: mark a bill paid or unpaid
 */
export async function GET(req: NextRequest) {
  try {
    const schoolId = new URL(req.url).searchParams.get('school_id');
    ensureRetrySweeper();
    if (!schoolId) {
      await requireStaff({ anyOf: ['SUPER_ADMIN'] });
      const schools = db.getSchools().map((s) => {
        const { charges: _charges, ...summary } = billingSummary(s.id);
        return { id: s.id, name: s.name, minutes_left: minutesLeft(s.id), price_per_min_inr: pricePerMinuteOf(s), custom_price: s.screening_call_price_per_min_inr !== undefined, ...summary };
      });
      return NextResponse.json({ schools });
    }
    const ctx = await requireSchoolAccess(schoolId, { anyOf: ['SCHOOL_ADMIN'] });
    const school = db.getSchoolById(ctx.schoolId);
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });
    return NextResponse.json({
      school_name: school.name,
      price_per_min_inr: pricePerMinuteOf(school),
      mode: sarvamEnv() ? 'live' : 'demo',
      ...billingSummary(school.id),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the call spend.' }, { status: 500 });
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
    if (typeof body.bill_id !== 'string' || typeof body.paid !== 'boolean') {
      return NextResponse.json({ error: 'bill_id and paid are required.' }, { status: 400 });
    }
    const bill = markBill(ctx.schoolId, body.bill_id, body.paid, typeof body.note === 'string' ? body.note : '');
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
