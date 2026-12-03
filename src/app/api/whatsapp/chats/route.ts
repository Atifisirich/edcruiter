import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { listChats } from '@/lib/whatsappInbox';
import { listTemplates } from '@/lib/whatsappTemplates';

/** GET ?school_id=…  Every WhatsApp chat at this school, the ones waiting for an answer first. */
export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSchoolAccess(req.nextUrl.searchParams.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const school = db.getSchoolById(ctx.schoolId);
    const wa = school?.whatsapp_hiring;
    const templates = school && wa ? await listTemplates(school) : null;
    const chats = listChats(ctx.schoolId, templates?.ok ? templates.templates : undefined);
    return NextResponse.json({
      number: wa && wa.status !== 'not_connected'
        ? { display: wa.display_number, name: wa.display_name, provider: wa.provider, status: wa.status }
        : null,
      chats,
      unread: chats.reduce((n, c) => n + c.unread, 0),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the chats.' }, { status: 500 });
  }
}
