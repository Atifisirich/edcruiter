/**
 * The teacher's answer to an offer letter: yes, or no with a reason. The teacher
 * answers on a private link (/offer/<token>), or staff record what the teacher
 * told them. Pure, so the rules are tested without a page or a server; the
 * routes save the updates, write the audit log and tell the school.
 *
 * Safe to import in the browser (no Node-only modules).
 */

import type { Candidate } from './types';

export const OFFER_DECLINE_REASONS = [
  { key: 'salary', label: 'Salary' },
  { key: 'location', label: 'Location or travel' },
  { key: 'other_offer', label: 'Took another offer' },
  { key: 'timing', label: 'Joining date does not suit' },
  { key: 'personal', label: 'Personal or family reasons' },
  { key: 'role_fit', label: 'The role is not right for me' },
  { key: 'other', label: 'Other reason' },
] as const;

export type OfferDeclineReasonKey = (typeof OFFER_DECLINE_REASONS)[number]['key'];

export const MAX_DECLINE_TEXT = 500;

export function isDeclineReasonKey(v: unknown): v is OfferDeclineReasonKey {
  return typeof v === 'string' && OFFER_DECLINE_REASONS.some((r) => r.key === v);
}

export function declineReasonLabel(key: string | undefined | null): string | undefined {
  return OFFER_DECLINE_REASONS.find((r) => r.key === key)?.label;
}

/** A private, hard-to-guess, URL-safe token: 24 random bytes, 32 characters. */
export function makeOfferToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** True for something that looks like a token makeOfferToken made. Cheap check before any lookup. */
export function looksLikeOfferToken(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{24,64}$/.test(v);
}

type OfferFields = Pick<
  Candidate,
  | 'offer_letter_sent_at'
  | 'offer_accepted_at'
  | 'offer_accepted_via'
  | 'rejected_by_school_at'
  | 'rejected_by_candidate_at'
  | 'rejected_by_candidate_reason'
  | 'rejected_by_candidate_reason_key'
  | 'joined_at'
  | 'not_joined_at'
>;

export type OfferAnswer = 'pending' | 'accepted' | 'declined';

export function offerAnswer(c: OfferFields): OfferAnswer {
  if (c.rejected_by_candidate_at) return 'declined';
  if (c.offer_accepted_at) return 'accepted';
  return 'pending';
}

/** Why the teacher cannot answer the offer now, or null when they can. */
export function cannotAnswer(c: OfferFields): string | null {
  if (c.rejected_by_school_at) return 'This offer is no longer open.';
  if (!c.offer_letter_sent_at) return 'No offer has been sent yet.';
  if (c.rejected_by_candidate_at) return 'This offer was already declined.';
  if (c.offer_accepted_at) return 'This offer was already accepted.';
  if (c.joined_at || c.not_joined_at) return 'This offer is already closed.';
  return null;
}

export type OfferUpdate =
  | { ok: true; updates: Partial<Candidate> }
  | { ok: false; error: string };

export function acceptOffer(c: OfferFields, via: 'link' | 'staff', nowIso: string = new Date().toISOString()): OfferUpdate {
  const no = cannotAnswer(c);
  if (no) return { ok: false, error: no };
  return { ok: true, updates: { offer_accepted_at: nowIso, offer_accepted_via: via } };
}

/**
 * Checks a reason for declining. A reason from the list is needed; words are
 * needed only for "Other reason". Words are capped at 500 characters.
 * Staff may give words alone (older way of recording), when allowWordsOnly.
 */
export function checkDeclineReason(
  key: unknown,
  text: unknown,
  opts: { allowWordsOnly?: boolean } = {}
): { ok: true; key?: OfferDeclineReasonKey; text: string } | { ok: false; error: string } {
  const words = typeof text === 'string' ? text.trim() : '';
  if (words.length > MAX_DECLINE_TEXT) return { ok: false, error: `Please keep the reason under ${MAX_DECLINE_TEXT} characters.` };
  const hasKey = key !== undefined && key !== null && key !== '';
  if (hasKey && !isDeclineReasonKey(key)) return { ok: false, error: 'Choose a reason from the list.' };
  if (!hasKey) {
    if (opts.allowWordsOnly && words.length >= 3) return { ok: true, text: words };
    return { ok: false, error: 'Choose a reason.' };
  }
  if (key === 'other' && words.length < 3) return { ok: false, error: 'Please write the reason in a few words.' };
  return { ok: true, key: key as OfferDeclineReasonKey, text: words };
}

export function declineOffer(
  c: OfferFields,
  input: { reason_key?: unknown; reason?: unknown },
  via: 'link' | 'staff',
  nowIso: string = new Date().toISOString()
): OfferUpdate {
  const no = cannotAnswer(c);
  if (no) return { ok: false, error: no };
  const r = checkDeclineReason(input.reason_key, input.reason);
  if (!r.ok) return r;
  return { ok: true, updates: declineUpdates(r.key, r.text, via, nowIso) };
}

/** The fields a decline sets. Shared by the teacher's link and staff recording it. */
export function declineUpdates(key: OfferDeclineReasonKey | undefined, text: string, via: 'link' | 'staff', nowIso: string): Partial<Candidate> {
  return {
    status: 'rejected',
    rejected_by_candidate_at: nowIso,
    rejected_by_candidate_reason: text || declineReasonLabel(key) || '',
    rejected_by_candidate_reason_key: key,
    rejected_by_candidate_via: via,
  };
}

/** The reason in plain words: "Salary: too low for me", "Salary", or just their words. */
export function declineReasonText(c: Pick<Candidate, 'rejected_by_candidate_reason' | 'rejected_by_candidate_reason_key'>): string {
  const label = c.rejected_by_candidate_reason_key !== 'other' ? declineReasonLabel(c.rejected_by_candidate_reason_key) : undefined;
  const words = (c.rejected_by_candidate_reason || '').trim();
  if (label && words && words !== label) return `${label}: ${words}`;
  return label || words || 'No reason given';
}

/** "Declined by candidate — Salary: too low for me". Null when they did not decline. */
export function describeDecline(c: Pick<Candidate, 'rejected_by_candidate_at' | 'rejected_by_candidate_reason' | 'rejected_by_candidate_reason_key'>): string | null {
  if (!c.rejected_by_candidate_at) return null;
  return `Declined by candidate — ${declineReasonText(c)}`;
}

/** A phone number as wa.me wants it: digits only, with India's 91 in front of a 10-digit number. Null when unusable. */
export function waNumber(phone: string | undefined | null): string | null {
  let d = (phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

/** A WhatsApp link that opens a chat with the teacher, with the offer message typed in. */
export function offerWhatsAppLink(phone: string | undefined | null, name: string, schoolName: string, link: string): string {
  const text = `Hello ${name}, ${schoolName ? `${schoolName} has` : 'we have'} sent you a job offer. Please open this link to accept or decline it: ${link}`;
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ''}?text=${encodeURIComponent(text)}`;
}
