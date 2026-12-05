/**
 * Sends the offer letter the ways HR chose and returns the lines to keep (see
 * offerSending.ts). Only "Email it from Edcruiter" sends anything; the other
 * ways are HR saying how they sent it themselves. When the email cannot go,
 * nothing is recorded and HR is told why, so an offer is never marked as
 * emailed when it was not.
 */

import { emailIsConfigured } from './emailClient';
import { emailOfferLetter } from './offerEmail';
import { offerSender, sendRecord, type SendChoice } from './offerSending';
import { absoluteLogoUrl } from './schoolLogo';
import type { OfferSendRecord, School, SentOfferLetter, User } from './types';

export async function deliverOffer(params: {
  school: School;
  letter: SentOfferLetter | undefined;
  token: string | undefined;
  choices: SendChoice[];
  actor: Pick<User, 'id' | 'name' | 'email'>;
  origin: string;
  nowIso?: string;
}): Promise<{ ok: true; records: OfferSendRecord[]; note?: string } | { ok: false; error: string }> {
  const { school, letter, token, choices, actor, origin } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const sender = offerSender(school.offer_email, actor, school);
  const records: OfferSendRecord[] = [];
  for (const choice of choices) {
    if (choice.channel === 'app_email') {
      if (!letter) return { ok: false, error: 'There is no saved copy of this letter to email. Add the letter details first.' };
      if (!token) return { ok: false, error: 'This offer has no link for the teacher yet. Make the offer link first.' };
      if (!emailIsConfigured()) return { ok: false, error: 'Email is not switched on for this site yet, so the letter cannot be emailed from here. Choose another way.' };
      const sent = await emailOfferLetter(choice.to as string, {
        letter,
        offerUrl: `${origin.replace(/\/$/, '')}/offer/${token}`,
        logoUrl: absoluteLogoUrl(school.logo_url, origin),
        sender,
      });
      if (!sent.ok) return { ok: false, error: `The email to ${choice.to} could not be sent${sent.detail ? ` (${sent.detail})` : ''}. Nothing was saved. Try again, or choose another way.` };
    }
    records.push(sendRecord(choice, actor, nowIso, sender));
  }
  return { ok: true, records, ...(choices.some((c) => c.channel === 'app_email') && sender.note ? { note: sender.note } : {}) };
}
