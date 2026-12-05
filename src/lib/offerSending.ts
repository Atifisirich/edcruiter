/**
 * How an offer letter reaches the teacher, and who it seems to come from.
 *
 * Each time HR sends the offer (or records that they sent it themselves) a
 * line is kept: the way (email from Edcruiter, their own email, WhatsApp,
 * handed over, other), where it went, when and by whom. Offers marked sent
 * before this have no lines; they still read as "marked sent".
 *
 * An offer emailed from Edcruiter leaves from Edcruiter's own address (only a
 * verified domain can really send), but shows the sender's name and sends the
 * teacher's reply to the person or address the school admin chose:
 *   hr_person       the HR person who sends it: "Priya at Green Valley", replies to Priya
 *   school_address  one school address: "HR team at Green Valley", replies to hr@school.com
 *
 * All pure, so the rules are tested without a page or a server.
 */

import { isRealEmail } from './offerTemplates';
import type { OfferEmailSetting, OfferSendChannel, OfferSendRecord, School, User } from './types';

export const OFFER_CHANNELS: { channel: OfferSendChannel; label: string; help: string }[] = [
  { channel: 'app_email', label: 'Email it from Edcruiter now', help: 'The letter and the reply link go to the teacher by email.' },
  { channel: 'own_email', label: 'I emailed it myself', help: 'From your own inbox.' },
  { channel: 'whatsapp', label: 'WhatsApp', help: 'You sent it on WhatsApp.' },
  { channel: 'in_person', label: 'Handed over / printed', help: 'Given to the teacher on paper.' },
  { channel: 'other', label: 'Another way', help: 'Write how.' },
];

const MAX_NOTE = 200;

/** The school admin's choice, cleaned before it is saved. */
export function parseOfferEmailSetting(input: unknown, by: string, nowIso = new Date().toISOString()):
  { ok: true; setting: OfferEmailSetting } | { ok: false; error: string } {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (r.sender === 'hr_person') return { ok: true, setting: { sender: 'hr_person', updated_by: by, updated_at: nowIso } };
  if (r.sender !== 'school_address') return { ok: false, error: 'Choose who offer letters come from.' };
  const address = typeof r.address === 'string' ? r.address.trim().toLowerCase() : '';
  if (!isRealEmail(address) || address.length > 254) return { ok: false, error: 'Type the school email address that replies should go to, e.g. hr@yourschool.com.' };
  const name = typeof r.name === 'string' ? r.name.replace(/[<>"\\\r\n,;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) : '';
  return { ok: true, setting: { sender: 'school_address', address, ...(name ? { name } : {}), updated_by: by, updated_at: nowIso } };
}

export interface OfferSender {
  /** The name the teacher sees the email from, e.g. "Priya at Green Valley School". */
  fromName: string;
  /** Where the teacher's reply goes. Empty when there is no real address to use. */
  replyTo: string;
  /** Set when the admin's choice could not be followed, in plain words for HR. */
  note?: string;
}

// The inbox shows about 60 characters of a name, so a long one is cut to the first name.
function nameAt(who: string, school: string): string {
  const full = `${who} at ${school}`;
  if (full.length <= 60) return full;
  const first = who.split(/\s+/)[0] || who;
  return `${first} at ${school}`;
}

/**
 * Who an offer emailed from Edcruiter seems to come from. Follows the school
 * admin's setting; an HR person without a real email of their own falls back
 * to the school's contact address, and says so.
 */
export function offerSender(
  setting: OfferEmailSetting | undefined,
  sender: Pick<User, 'name' | 'email'>,
  school: Pick<School, 'name' | 'primary_contact'>,
): OfferSender {
  const schoolName = school.name || 'the school';
  const schoolContact = isRealEmail(school.primary_contact?.email) ? school.primary_contact.email.trim() : '';
  if (setting?.sender === 'school_address' && isRealEmail(setting.address)) {
    return { fromName: nameAt(setting.name || 'HR', schoolName), replyTo: setting.address.trim() };
  }
  if (isRealEmail(sender.email)) return { fromName: nameAt(sender.name || 'HR', schoolName), replyTo: sender.email.trim() };
  return {
    fromName: nameAt(sender.name || 'HR', schoolName),
    replyTo: schoolContact,
    note: schoolContact
      ? `Your login email cannot receive replies, so the teacher's reply goes to ${schoolContact}.`
      : 'Your login email cannot receive replies, and the school has no contact email, so the teacher cannot reply to this email.',
  };
}

/** Digits of a phone number, for a WhatsApp record. Null when it is not a phone number. */
function phoneOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^\d+]/g, '');
  const bare = digits.replace(/^\+/, '');
  return /^\d{10,15}$/.test(bare) ? digits : null;
}

export interface SendChoice {
  channel: OfferSendChannel;
  to?: string;
  note?: string;
}

/**
 * The ways HR says the offer went (or is to go) to the teacher, checked. Each
 * way at most once; at least one. The teacher's email or phone is used when
 * none is typed.
 */
export function parseSendChoices(input: unknown, teacher: { email?: string; phone?: string }):
  { ok: true; choices: SendChoice[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || input.length === 0) return { ok: false, error: 'Choose how the offer letter goes to the teacher.' };
  const seen = new Set<OfferSendChannel>();
  const out: SendChoice[] = [];
  for (const raw of input.slice(0, OFFER_CHANNELS.length) as Record<string, unknown>[]) {
    const channel = raw?.channel as OfferSendChannel;
    if (!OFFER_CHANNELS.some((c) => c.channel === channel)) return { ok: false, error: 'That way of sending is not one we know.' };
    if (seen.has(channel)) continue;
    seen.add(channel);
    const typed = typeof raw.to === 'string' ? raw.to.trim() : '';
    const note = typeof raw.note === 'string' ? raw.note.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE) : '';
    if (channel === 'app_email' || channel === 'own_email') {
      const to = (typed || teacher.email || '').trim().toLowerCase();
      if (!isRealEmail(to)) {
        return { ok: false, error: typed ? `${typed} is not an email address.` : 'This teacher has no email address. Type one, or choose another way.' };
      }
      out.push({ channel, to, ...(note ? { note } : {}) });
    } else if (channel === 'whatsapp') {
      const to = phoneOf(typed || teacher.phone);
      if (!to) return { ok: false, error: typed ? `${typed} is not a phone number.` : 'This teacher has no phone number. Type the WhatsApp number.' };
      out.push({ channel, to, ...(note ? { note } : {}) });
    } else if (channel === 'other') {
      if (note.length < 3) return { ok: false, error: 'Write how the offer was sent.' };
      out.push({ channel, note });
    } else {
      out.push({ channel, ...(note ? { note } : {}) });
    }
  }
  return { ok: true, choices: out };
}

/** The line kept for one way the offer went. */
export function sendRecord(
  choice: SendChoice,
  by: { id: string; name: string },
  nowIso: string,
  sender?: OfferSender,
): OfferSendRecord {
  return {
    channel: choice.channel,
    at: nowIso,
    by_id: by.id,
    by_name: by.name,
    ...(choice.to ? { to: choice.to } : {}),
    ...(choice.channel === 'app_email' && sender ? { from_name: sender.fromName, ...(sender.replyTo ? { reply_to: sender.replyTo } : {}) } : {}),
    ...(choice.note ? { note: choice.note } : {}),
  };
}

/** "4 Dec, 3:10 pm", in India time. */
export function sendTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
    .replace(/\s?(am|pm)$/i, (m) => m.toLowerCase());
}

/** One plain line for a send, e.g. "Sent by email to x@y.com by Priya on 4 Dec, 3:10 pm". */
export function sendLine(r: OfferSendRecord): string {
  const how = r.channel === 'app_email' ? `Sent by email${r.to ? ` to ${r.to}` : ''}`
    : r.channel === 'own_email' ? `Emailed${r.to ? ` to ${r.to}` : ''} from their own inbox`
    : r.channel === 'whatsapp' ? `Sent on WhatsApp${r.to ? ` to ${r.to}` : ''}`
    : r.channel === 'in_person' ? 'Handed over / printed'
    : `Sent another way${r.note ? ` (${r.note})` : ''}`;
  return `${how} by ${r.by_name} on ${sendTime(r.at)}`;
}

/** Every line for an offer, oldest first. An offer marked sent before sends were kept gets one line saying so. */
export function sendHistory(c: { offer_sends?: OfferSendRecord[]; offer_letter_sent_at?: string; offer_letter?: { sent_by?: string } }): string[] {
  if (c.offer_sends?.length) return [...c.offer_sends].sort((a, b) => a.at.localeCompare(b.at)).map(sendLine);
  if (!c.offer_letter_sent_at) return [];
  const by = c.offer_letter?.sent_by ? ` by ${c.offer_letter.sent_by}` : '';
  return [`Marked sent${by} on ${sendTime(c.offer_letter_sent_at)}. How it was sent was not recorded.`];
}
