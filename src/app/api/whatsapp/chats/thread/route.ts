import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { toWhatsAppE164, formatWhatsAppDisplay } from '@/lib/whatsapp';
import { candidateForContact, directionOf, getThread, hasConsent, markChatRead, messageText, optedOut, windowExpiry } from '@/lib/whatsappInbox';
import { listTemplates } from '@/lib/whatsappTemplates';
import { signInLinkFor, INVITE_LINK_VALIDITY_SEC } from '@/lib/assessmentInvite';
import { createCandidateMagicLinkToken } from '@/lib/session';

/**
 * GET ?school_id=…&contact=91…  or  &candidate_id=…
 * One chat: its messages, whether the 24-hour window is open, and the values a
 * template's blanks can be filled with for this teacher. Opening it marks the
 * teacher's messages as read.
 */
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const ctx = await requireSchoolAccess(q.get('school_id'), { anyOf: HIRING_TEAM, managementView: true });
    const school = db.getSchoolById(ctx.schoolId)!;

    let candidate = q.get('candidate_id') ? db.getCandidateById(ctx.schoolId, q.get('candidate_id')!) : undefined;
    if (q.get('candidate_id') && !candidate) return NextResponse.json({ error: 'Teacher not found at this school.' }, { status: 404 });
    const contact = candidate ? toWhatsAppE164(candidate.phone || '') : toWhatsAppE164(`+${(q.get('contact') || '').replace(/\D/g, '')}`);
    if (!contact) return NextResponse.json({ error: candidate ? 'This teacher has no usable phone number.' : 'Choose a chat.' }, { status: 400 });

    const rows = getThread(ctx.schoolId, contact);
    candidate = candidate ?? candidateForContact(ctx.schoolId, contact, rows);
    if (ctx.user.role !== 'FINAL_DECISION_MAKER' && ctx.user.role !== 'INSTITUTE_HEAD') markChatRead(ctx.schoolId, contact);

    const templates = await listTemplates(school);
    const list = templates.ok ? templates.templates : undefined;
    const profile = [...rows].reverse().find((m) => m.contact_name)?.contact_name;

    const values = candidate ? {
      name: candidate.name,
      first_name: candidate.name.split(/\s+/)[0],
      school: school.name,
      // A teacher who has yet to choose a subject is simply applying for "teaching".
      subject: /^(general|all subjects)?$/i.test((candidate.applied_subject || '').trim()) ? 'teaching' : candidate.applied_subject,
      application_id: candidate.invite_code || candidate.id,
      test_link: signInLinkFor(candidate),
      link_code: createCandidateMagicLinkToken(candidate.id, candidate.school_id, INVITE_LINK_VALIDITY_SEC),
    } : null;

    return NextResponse.json({
      contact,
      display: formatWhatsAppDisplay(contact),
      name: candidate?.name || profile || formatWhatsAppDisplay(contact),
      candidate: candidate ? { id: candidate.id, name: candidate.name, subject: candidate.applied_subject, segment: candidate.applied_segment, status: candidate.status } : null,
      window_expires_at: windowExpiry(ctx.schoolId, contact, rows),
      opted_out: optedOut(candidate?.id),
      consent: hasConsent(candidate?.id),
      values,
      templates_error: templates.ok ? null : templates.error,
      messages: rows.map((m) => ({
        id: m.id,
        direction: directionOf(m),
        text: messageText(m, list),
        template: directionOf(m) === 'out' && m.template_name !== 'freeform' ? m.template_name : null,
        at: m.created_at,
        status: m.status,
        sender: m.sender?.name || null,
        media: m.media ? { kind: m.media.kind, filename: m.media.filename, mime: m.media.mime, caption: m.media.caption } : null,
        error: m.status === 'failed' || m.status === 'skipped_no_consent' ? (m.error_title || (m.status === 'skipped_no_consent' ? 'Not sent: no WhatsApp consent on file.' : 'Not delivered.')) : null,
      })),
    });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load this chat.' }, { status: 500 });
  }
}
