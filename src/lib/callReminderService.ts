/**
 * "Please pay" reminders the platform owner sends a school: an email to its
 * admins and a notice in their dashboard that stays until nothing is owed.
 * Server only.
 */

import { db } from './db';
import { dueInr } from './callBillingService';
import { outOfMinutes } from './callTopupService';
import { formatInr } from './callBilling';
import { sendEmail } from './emailClient';
import { escapeHtml } from './escapeHtml';
import { appOrigin } from './googleOAuth';
import type { School } from './types';

const owed = (schoolId: string) => ({ due_inr: dueInr(schoolId), out_of_minutes: outOfMinutes(schoolId) });

export function reminderFor(schoolId: string) {
  const reminder = db.getSchoolById(schoolId)?.payment_reminder;
  if (!reminder) return null;
  const o = owed(schoolId);
  return o.due_inr > 0 || o.out_of_minutes ? { ...reminder, ...o } : null;
}

function recipients(school: School): string[] {
  const admins = db.getUsersBySchool(school.id).filter((u) => u.role === 'SCHOOL_ADMIN').map((u) => u.email);
  return [...new Set([school.primary_contact?.email, ...admins].map((e) => (e ?? '').trim().toLowerCase()).filter((e) => e.includes('@')))];
}

export async function sendReminder(schoolId: string, message: string, by: string, now: Date = new Date()):
  Promise<{ ok: true; emailed: number } | { ok: false; error: string }> {
  const school = db.getSchoolById(schoolId);
  if (!school) return { ok: false, error: 'School not found.' };
  const o = owed(schoolId);
  if (o.due_inr <= 0 && !o.out_of_minutes) return { ok: false, error: 'This school owes nothing right now.' };
  const note = message.replace(/[<>]/g, '').trim().slice(0, 500);
  db.updateSchool(schoolId, { payment_reminder: { sent_at: now.toISOString(), by, ...(note ? { message: note } : {}) } });

  const subject = o.due_inr > 0 ? `Payment due: ${formatInr(o.due_inr)} for AI calling` : 'AI calls paused: your calling minutes have run out';
  const paras = [
    o.due_inr > 0
      ? `${school.name} has ${formatInr(o.due_inr)} to pay for AI screening calls on Edcruiter.`
      : `${school.name} has no AI calling minutes left, so no calls are being placed.`,
    ...(note ? [note] : []),
    o.due_inr > 0 ? 'Download your invoice and send the payment details from the AI calling spend page.' : 'Buy more minutes from the AI calling spend page.',
  ];
  const url = `${appOrigin()}/admin/ai-spend`;
  const text = [...paras, `Open AI calling spend: ${url}`, '— Edcruiter'].join('\n\n');
  const html = `${paras.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}<p><a href="${url}">Open AI calling spend</a></p><p>— Edcruiter</p>`;
  let emailed = 0;
  for (const to of recipients(school)) {
    const r = await sendEmail({ to, subject, text, html, kind: 'account' }).catch(() => null);
    if (r?.ok) emailed++;
  }
  return { ok: true, emailed };
}
