import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { invoicePdf } from '@/lib/invoicePdf';

/** GET ?school_id=…&id=…   the invoice PDF for a paid top-up (school admin or platform owner). */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const ctx = await requireSchoolAccess(url.searchParams.get('school_id'), { anyOf: ['SCHOOL_ADMIN'], managementView: true });
    const topup = db.getCallTopups(ctx.schoolId).find((t) => t.id === url.searchParams.get('id'));
    if (!topup?.invoice_no) return NextResponse.json({ error: 'There is no invoice for this.' }, { status: 404 });
    const pdf = await invoicePdf(topup);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${topup.invoice_no.replace(/\//g, '-')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not make the invoice.' }, { status: 500 });
  }
}
