import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { closeDueBills } from '@/lib/callBillingService';
import { platformBilling } from '@/lib/callTopupService';
import { billInvoicePdf } from '@/lib/invoicePdf';

/** GET ?school_id=…&id=…   the invoice PDF for a call bill, paid or not (school admin or platform owner). */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const ctx = await requireSchoolAccess(url.searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], managementView: true });
    closeDueBills(ctx.schoolId);
    const bill = db.getCallBills(ctx.schoolId).find((b) => b.id === url.searchParams.get('id'));
    if (!bill?.invoice) return NextResponse.json({ error: 'There is no invoice for this yet.' }, { status: 404 });
    const pdf = await billInvoicePdf(bill, platformBilling());
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${bill.invoice.no.replace(/\//g, '-')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not make the invoice.' }, { status: 500 });
  }
}
