import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireStaff } from '@/lib/auth';
import { parsePlatformBilling } from '@/lib/callTopups';
import { platformBilling } from '@/lib/callTopupService';

/** The platform owner's payment QR, UPI ID, invoice details and minute packs. */
export async function GET() {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    return NextResponse.json({ settings: platformBilling() });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the payment settings.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const parsed = parsePlatformBilling(await req.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    return NextResponse.json({ settings: db.savePlatformBilling(parsed.settings) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the payment settings.' }, { status: 500 });
  }
}
