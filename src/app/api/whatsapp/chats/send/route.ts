import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rateLimit';
import { toWhatsAppE164 } from '@/lib/whatsapp';
import { candidateForContact, sendInboxMessage, type InboxSend } from '@/lib/whatsappInbox';
import { findTemplate } from '@/lib/whatsappTemplates';

/**
 * POST { school_id, contact | candidate_id, text }                       a typed reply (24-hour window only)
 * POST { school_id, contact | candidate_id, template: { name, language,
 *        body_vars, header_vars?, button_vars? }, consent_confirmed? }   an approved template
 * Sent from the school's own WhatsApp number, and recorded with who sent it.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM });
    assertSchoolActive(ctx.schoolId);
    const rl = checkRateLimit(req, 'whatsapp-inbox-send', { max: 300, windowMs: 60 * 60_000 });
    if (!rl.allowed) return NextResponse.json({ error: 'Too many messages this hour. Wait a little.' }, { status: 429 });

    const school = db.getSchoolById(ctx.schoolId);
    if (!school?.whatsapp_hiring || school.whatsapp_hiring.status === 'not_connected') {
      return NextResponse.json({ error: 'Connect the school WhatsApp number first (Set up → WhatsApp).' }, { status: 400 });
    }

    let candidate = body.candidate_id ? db.getCandidateById(ctx.schoolId, String(body.candidate_id)) : undefined;
    if (body.candidate_id && !candidate) return NextResponse.json({ error: 'Teacher not found at this school.' }, { status: 404 });
    const contact = candidate ? toWhatsAppE164(candidate.phone || '') : toWhatsAppE164(`+${String(body.contact || '').replace(/\D/g, '')}`);
    if (!contact) return NextResponse.json({ error: 'This teacher has no usable phone number.' }, { status: 400 });
    candidate = candidate ?? candidateForContact(ctx.schoolId, contact);

    let send: InboxSend;
    if (body.template) {
      const tpl = await findTemplate(school, String(body.template.name || ''), String(body.template.language || ''));
      if (!tpl) return NextResponse.json({ error: 'That template is not on this WhatsApp number. Reload the templates.' }, { status: 400 });
      const strings = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? '')) : []);
      send = {
        kind: 'template',
        template: tpl,
        bodyVars: strings(body.template.body_vars),
        headerVars: strings(body.template.header_vars),
        buttonVars: Array.isArray(body.template.button_vars)
          ? body.template.button_vars.map((b: { index?: number; text?: string }) => ({ index: Number(b?.index) || 0, text: String(b?.text ?? '') }))
          : [],
      };
    } else {
      send = { kind: 'text', text: String(body.text || '') };
    }

    const result = await sendInboxMessage({
      school, contact, candidateId: candidate?.id,
      sender: { id: ctx.user.id, name: ctx.user.name },
      send,
      consentConfirmed: body.consent_confirmed === true,
    });

    auditAsStaff(ctx, ctx.schoolId, {
      action: 'WHATSAPP_INBOX_SEND',
      resource: candidate ? `Candidate: ${candidate.name}` : 'WhatsApp chat',
      details: result.ok
        ? (send.kind === 'template' ? `Sent template ${send.template.name}.` : 'Sent a typed WhatsApp reply.')
        : `Not sent: ${result.error}`,
    });

    if (!result.ok) return NextResponse.json({ error: result.error, consent_needed: !!result.consentNeeded }, { status: result.consentNeeded ? 409 : 400 });
    return NextResponse.json({ ok: true, id: result.message.id, status: result.message.status });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not send the message.' }, { status: 500 });
  }
}
