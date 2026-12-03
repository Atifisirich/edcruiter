import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { graphGet, resolveCredentials } from '@/lib/whatsappClient';

/**
 * GET ?school_id=…&id=wam_…  The photo, document or voice note a teacher sent.
 * Meta keeps the file and gives a short-lived link that needs the school's
 * token, so the file is fetched here and passed through to the hiring team.
 */
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const ctx = await requireSchoolAccess(q.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const row = db.getWhatsAppMessagesBySchool(ctx.schoolId).find((m) => m.id === q.get('id'));
    if (!row?.media) return NextResponse.json({ error: 'No file on this message.' }, { status: 404 });
    const school = db.getSchoolById(ctx.schoolId)!;
    const creds = resolveCredentials(school);
    const meta = await graphGet<{ url: string; mime_type?: string }>(creds, row.media.media_id);
    if (!meta.ok) return NextResponse.json({ error: 'WhatsApp no longer has this file (Meta keeps them for about 30 days).' }, { status: 410 });
    const file = await fetch(meta.data.url, { headers: { Authorization: `Bearer ${creds.token}` } });
    if (!file.ok || !file.body) return NextResponse.json({ error: 'Could not download the file from WhatsApp.' }, { status: 502 });
    const type = row.media.mime || meta.data.mime_type || 'application/octet-stream';
    // Only plain pictures, sound, video and PDFs open in the browser. Anything
    // else a teacher sends (an HTML or SVG file, say) is downloaded, never run on our site.
    const safeInline = /^(image\/(png|jpe?g|webp|gif)|audio\/|video\/|application\/pdf$)/.test(type);
    const filename = (row.media.filename || `whatsapp-${row.media.kind}`).replace(/[^\w.\- ]/g, '_');
    return new Response(file.body, {
      headers: {
        'Content-Type': type,
        'Content-Disposition': `${q.get('download') || !safeInline ? 'attachment' : 'inline'}; filename="${filename}"`,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; media-src 'self'",
      },
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not open the file.' }, { status: 500 });
  }
}
