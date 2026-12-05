/**
 * The offer letter as an email to the teacher: the school's logo and name at
 * the top, the letter itself, and a button to the teacher's private offer link
 * where they accept or decline. Sent from Edcruiter's address in the sender's
 * name, with replies going to the person or address the school chose (see
 * offerSending.ts).
 */

import { sendEmail, type EmailOutcome } from './emailClient';
import { offerRef, standardLetterText } from './offerTemplates';
import type { OfferSender } from './offerSending';
import type { SentOfferLetter } from './types';

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export interface OfferEmailInput {
  letter: SentOfferLetter;
  /** The full link to the teacher's offer page. */
  offerUrl: string;
  /** A full https link to the school's logo, or empty. */
  logoUrl: string;
  sender: OfferSender;
}

/** Subject, plain text and HTML of the offer email. Pure. */
export function offerEmailContent({ letter, offerUrl, logoUrl, sender }: OfferEmailInput): { subject: string; text: string; html: string } {
  const d = letter.details;
  const school = d.school_name || 'the school';
  const body = letter.text ?? standardLetterText(d);
  const replyLine = sender.replyTo
    ? `If you have a question, reply to this email. It goes to ${sender.replyTo}.`
    : `If you have a question, please contact ${school}.`;
  const subject = `Offer letter from ${school}: ${d.designation}`;
  const text = [
    school,
    `Ref: ${offerRef(d)} · ${d.issue_date}`,
    '',
    body,
    '',
    `Please accept or decline the offer here: ${offerUrl}`,
    '',
    replyLine,
  ].join('\n');

  const paragraphs = body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`).join('');
  const logo = logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" height="56" style="display:block;max-height:56px;max-width:200px;margin:0 0 10px"/>` : '';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;font-size:15px;line-height:1.55;max-width:640px;margin:0 auto">
<div style="border-bottom:2px solid #ea580c;padding-bottom:14px;margin-bottom:20px">${logo}<div style="font-size:20px;font-weight:bold;color:#0f172a">${escapeHtml(school)}</div>${d.branch_name ? `<div style="font-size:13px;color:#64748b">${escapeHtml(d.branch_name)}</div>` : ''}<div style="font-size:12px;color:#64748b;margin-top:6px">Ref: ${escapeHtml(offerRef(d))} · ${escapeHtml(d.issue_date)}</div></div>
${paragraphs}
<p style="margin:24px 0"><a href="${escapeHtml(offerUrl)}" style="display:inline-block;padding:12px 22px;background:#059669;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold">Accept or decline the offer</a></p>
<p style="font-size:13px;color:#64748b">${escapeHtml(replyLine)}</p>
</div>`;
  return { subject, text, html };
}

/** Emails the offer letter to the teacher. Never throws; the outcome says whether it went. */
export async function emailOfferLetter(to: string, input: OfferEmailInput): Promise<EmailOutcome> {
  const { subject, text, html } = offerEmailContent(input);
  return sendEmail({
    to,
    subject,
    text,
    html,
    kind: 'interview',
    displayName: input.sender.fromName,
    ...(input.sender.replyTo ? { replyTo: input.sender.replyTo } : {}),
  }).catch((e) => ({ ok: false as const, reason: 'send_failed' as const, detail: e instanceof Error ? e.message : '' }));
}
