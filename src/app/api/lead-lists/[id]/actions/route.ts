import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { assertSchoolActive, auditAsStaff, authErrorResponse, requireSchoolAccess } from '@/lib/auth';
import { HIRING_TEAM } from '@/lib/permissions';
import { moveLead, requeue, setLead } from '@/lib/leadActions';
import { leadListView } from '@/lib/leadListView';
import { notifyCandidateDeclined } from '@/lib/candidateOutcome';
import { sarvamEnv } from '@/lib/screeningCall';
import { checkRateLimit } from '@/lib/rateLimit';
import { toWhatsAppE164 } from '@/lib/whatsapp';
import { sendInboxMessage } from '@/lib/whatsappInbox';
import { findTemplate } from '@/lib/whatsappTemplates';
import { signInLinkFor, INVITE_LINK_VALIDITY_SEC } from '@/lib/assessmentInvite';
import { createCandidateMagicLinkToken } from '@/lib/session';
import { personalise } from '@/lib/leadMessage';
import type { Candidate, School } from '@/lib/types';

/** The most people one WhatsApp send reaches, so a request stays well inside the time limit. */
const MAX_WHATSAPP = 300;

function valuesFor(c: Candidate, school: School) {
  return {
    name: c.name,
    first_name: c.name.split(/\s+/)[0],
    school: school.name,
    // Someone with no subject yet is simply applying for "teaching".
    subject: /^(general|all subjects)?$/i.test((c.applied_subject || '').trim()) ? 'teaching' : c.applied_subject,
    application_id: c.invite_code || c.id,
    test_link: signInLinkFor(c),
    link_code: createCandidateMagicLinkToken(c.id, c.school_id, INVITE_LINK_VALIDITY_SEC),
  };
}

/**
 * HR acting on several people on a lead list at once.
 *   POST { school_id, action, lead_ids }
 *     to_good_fit → from Need a look or Set aside into Good fits (still on the list, nothing sent)
 *     move        → from Good fits into Candidates (and the test link, if the list sends it)
 *     set_aside   → put aside, kept on the list's report
 *     recall      → back in the calling queue (for example everyone with no answer)
 *     move_back   → out of Good fits or Candidates and back into Need a look; nothing is deleted
 *     decline     → a polite "not this time" message, once, for people set aside
 *     whatsapp    → one approved WhatsApp template to each of them, its blanks filled per person
 *                   ({ template: { name, language, body_vars, header_vars, button_vars }, consent_confirmed? })
 *
 * People reach Candidates only from Good fits, so nobody skips a step by mistake.
 * (A call the AI judges a good fit still moves them on by itself, as the list is set up.)
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const ctx = await requireSchoolAccess(body.school_id, { anyOf: HIRING_TEAM, managementView: true });
    assertSchoolActive(ctx.schoolId);
    const list = db.getLeadList(ctx.schoolId, id);
    if (!list) return NextResponse.json({ error: 'List not found.' }, { status: 404 });
    const ids = new Set<string>(Array.isArray(body.lead_ids) ? body.lead_ids.filter((x: unknown): x is string => typeof x === 'string') : []);
    const people = db.getLeadsOfList(ctx.schoolId, id).filter((c) => ids.has(c.id));
    if (!people.length) return NextResponse.json({ error: 'Choose at least one person.' }, { status: 400 });
    let done = 0;
    let note = '';

    if (body.action === 'to_good_fit') {
      const now = new Date().toISOString();
      for (const c of people) {
        if (c.lead?.status !== 'needs_look' && c.lead?.status !== 'set_aside') continue;
        db.updateCandidate(ctx.schoolId, c.id, {
          lead: { ...c.lead, status: 'good_fit', updated_at: now, reason: `Moved to Good fits by ${ctx.user.name}`, reason_key: 'moved by hr' },
        });
        done++;
      }
    } else if (body.action === 'move') {
      let invited = 0;
      for (const c of people) {
        if (c.lead?.status !== 'good_fit') continue;
        const fresh = db.getCandidateById(ctx.schoolId, c.id);
        if (!fresh) continue;
        // Someone who already got the test link (moved before, then moved back) is not sent it twice.
        const r = await moveLead(fresh, list, { invite: list.on_good_fit === 'move_and_invite' && !fresh.lead?.invited, demo: !sarvamEnv() });
        done++;
        if (r.invited) invited++;
      }
      note = list.on_good_fit === 'move_and_invite' ? ` The test link went to ${invited} of them.` : '';
    } else if (body.action === 'set_aside') {
      for (const c of people) {
        if (c.lead?.status === 'moved' || c.lead?.status === 'calling') continue;
        setLead(c, 'set_aside', { text: `Set aside by ${ctx.user.name}`, key: 'set aside by hr' });
        done++;
      }
    } else if (body.action === 'move_back') {
      const now = new Date().toISOString();
      for (const c of people) {
        if (c.lead?.status !== 'moved' && c.lead?.status !== 'good_fit') continue;
        // Keeps whether the test link went out, so a later move does not send it again.
        db.updateCandidate(ctx.schoolId, c.id, {
          lead: { ...c.lead, status: 'needs_look', moved_at: undefined, updated_at: now, reason: `Moved back by ${ctx.user.name}`, reason_key: 'moved back' },
        });
        done++;
      }
    } else if (body.action === 'recall') {
      done = requeue(people);
      if (done && list.status === 'done') db.updateLeadList(ctx.schoolId, id, { status: 'paused' });
    } else if (body.action === 'decline') {
      for (const c of people.filter((p) => p.lead?.status === 'set_aside')) {
        const r = await notifyCandidateDeclined(ctx.schoolId, c.id).catch(() => undefined);
        if (r && (r.whatsapp || r.email)) done++;
      }
      note = done < people.length ? ` ${people.length - done} could not be told (no WhatsApp consent, no usable email, or already told).` : '';
    } else if (body.action === 'whatsapp') {
      const school = db.getSchoolById(ctx.schoolId);
      if (!school?.whatsapp_hiring || school.whatsapp_hiring.status === 'not_connected') {
        return NextResponse.json({ error: 'Connect the school WhatsApp number first (Set up → WhatsApp).' }, { status: 400 });
      }
      if (people.length > MAX_WHATSAPP) return NextResponse.json({ error: `Choose at most ${MAX_WHATSAPP} people for one message.` }, { status: 400 });
      if (!checkRateLimit(req, 'lead-whatsapp', { max: 20, windowMs: 60 * 60_000 }).allowed) {
        return NextResponse.json({ error: 'Too many WhatsApp sends this hour. Wait a little.' }, { status: 429 });
      }
      const t = body.template ?? {};
      const tpl = await findTemplate(school, String(t.name || ''), String(t.language || ''));
      if (!tpl) return NextResponse.json({ error: 'That template is not on this WhatsApp number. Reload the templates.' }, { status: 400 });
      const strings = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? '')) : []);
      const bodyVars = strings(t.body_vars);
      const headerVars = strings(t.header_vars);
      const buttonVars: { index: number; text: string }[] = Array.isArray(t.button_vars)
        ? t.button_vars.map((b: { index?: number; text?: string }) => ({ index: Number(b?.index) || 0, text: String(b?.text ?? '') }))
        : [];
      const why = new Map<string, number>();
      for (const c of people) {
        const contact = toWhatsAppE164(c.phone || '');
        if (!contact) { why.set('no usable phone number', (why.get('no usable phone number') ?? 0) + 1); continue; }
        const v = valuesFor(c, school);
        const r = await sendInboxMessage({
          school, contact, candidateId: c.id,
          sender: { id: ctx.user.id, name: ctx.user.name },
          send: {
            kind: 'template', template: tpl,
            bodyVars: personalise(bodyVars, v),
            headerVars: personalise(headerVars, v),
            buttonVars: buttonVars.map((b) => ({ index: b.index, text: personalise([b.text], v)[0] })),
          },
          consentConfirmed: body.consent_confirmed === true,
        }).catch(() => ({ ok: false as const, error: 'could not be sent' }));
        if (r.ok) done++;
        else {
          const k = 'consentNeeded' in r && r.consentNeeded ? 'no WhatsApp consent' : /STOP/.test(r.error) ? 'asked for no messages' : r.error.replace(/\.$/, '');
          why.set(k, (why.get(k) ?? 0) + 1);
        }
      }
      note = why.size ? ` Not sent to ${people.length - done}: ${[...why].map(([k, n]) => `${n} ${k}`).join('; ')}.` : '';
    } else {
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    }

    const word = { to_good_fit: 'Moved to Good fits', move: 'Moved to Candidates', move_back: 'Moved back to Need a look', whatsapp: 'WhatsApp sent to', set_aside: 'Set aside', recall: 'Put back in the calling queue', decline: 'Sent a polite decline to' }[body.action as 'move'];
    auditAsStaff(ctx, ctx.schoolId, { action: `LEADS_${String(body.action).toUpperCase()}`, resource: `Lead list: ${list.name}`, details: `${word}: ${done} ${done === 1 ? 'person' : 'people'}.` });
    return NextResponse.json({ done, message: `${word}: ${done} ${done === 1 ? 'person' : 'people'}.${note}`, view: leadListView(ctx.schoolId, db.getLeadList(ctx.schoolId, id) ?? list) });
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not do that.' }, { status: 500 });
  }
}
