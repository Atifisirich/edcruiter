/**
 * The WhatsApp inbox: every message a school sent a teacher and every reply,
 * grouped into one chat per phone number. A chat is "every message row whose
 * to_e164 is this number" (for a reply, to_e164 holds the teacher's number).
 *
 * WhatsApp's rules, kept here in one place:
 *   - after the teacher writes, the school may type anything for 24 hours;
 *   - outside that window only an approved template may be sent;
 *   - a teacher who replied STOP gets nothing more;
 *   - a template needs the teacher's agreement to be messaged (consent), which
 *     the recruiter can confirm at the moment of sending.
 */

import { db } from './db';
import { isHiringTeam } from './permissions';
import { toWhatsAppE164, formatWhatsAppDisplay } from './whatsapp';
import { fillTemplate, type WaTemplate } from './whatsappTemplates';
import { sendFromInbox, type InboxTemplateSend } from './whatsappClient';
import type { Candidate, School, WhatsAppMessageLog } from './types';

export const WINDOW_MS = 24 * 60 * 60_000;

export interface ChatSummary {
  contact: string;
  display: string;
  name: string;
  candidate?: { id: string; name: string; subject?: string; status?: string };
  last: { text: string; at: string; direction: 'in' | 'out'; status: string };
  unread: number;
  window_expires_at: string | null;
  opted_out: boolean;
}

export const directionOf = (m: WhatsAppMessageLog): 'in' | 'out' => (m.direction === 'in' ? 'in' : 'out');

/** What a message says, for a list or a bubble. Older sends kept only the template name and its values. */
export function messageText(m: WhatsAppMessageLog, templates?: WaTemplate[]): string {
  if (m.text) return m.text;
  if (m.media) return m.media.caption || { image: 'Photo', document: m.media.filename || 'Document', audio: 'Voice note', video: 'Video', sticker: 'Sticker' }[m.media.kind];
  if (m.template_name === 'freeform') return m.template_vars?.[0] || '';
  const t = templates?.find((x) => x.name === m.template_name);
  if (t) return fillTemplate(t.body, m.template_vars || []);
  return `Template "${m.template_name}"${m.template_vars?.length ? `: ${m.template_vars.join(' · ')}` : ''}`;
}

function rowsFor(schoolId: string, contact: string): WhatsAppMessageLog[] {
  return db.getWhatsAppMessagesBySchool(schoolId)
    .filter((m) => m.to_e164 === contact)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** The candidate a phone number belongs to at this school: the one this chat last involved, or the newest record. */
export function candidateForContact(schoolId: string, contact: string, rows?: WhatsAppMessageLog[]): Candidate | undefined {
  const linked = [...(rows ?? rowsFor(schoolId, contact))].reverse().find((m) => m.candidate_id)?.candidate_id;
  if (linked) {
    const c = db.getCandidateById(schoolId, linked);
    if (c) return c;
  }
  return db.getCandidatesBySchool(schoolId, { leads: 'include', notResponding: 'include' })
    .filter((c) => c.phone && toWhatsAppE164(c.phone) === contact)
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
}

/** When the 24-hour window for typed messages closes, or null when it is closed. */
export function windowExpiry(schoolId: string, contact: string, rows?: WhatsAppMessageLog[], now = Date.now()): string | null {
  const lastIn = [...(rows ?? rowsFor(schoolId, contact))].reverse().find((m) => directionOf(m) === 'in');
  if (!lastIn) return null;
  const until = new Date(lastIn.created_at).getTime() + WINDOW_MS;
  return until > now ? new Date(until).toISOString() : null;
}

export function optedOut(candidateId: string | undefined): boolean {
  if (!candidateId) return false;
  const c = db.getConsent(candidateId, 'whatsapp');
  return !!c && !c.granted && !!c.revoked_at;
}

export function hasConsent(candidateId: string | undefined): boolean {
  return !!candidateId && !!db.getConsent(candidateId, 'whatsapp')?.granted;
}

/** Every chat at this school, the ones waiting for an answer first, then the newest. */
export function listChats(schoolId: string, templates?: WaTemplate[], now = Date.now()): ChatSummary[] {
  const byContact = new Map<string, WhatsAppMessageLog[]>();
  for (const m of db.getWhatsAppMessagesBySchool(schoolId)) {
    if (m.status === 'skipped_no_consent' && !m.text) continue;
    const list = byContact.get(m.to_e164) ?? [];
    list.push(m);
    byContact.set(m.to_e164, list);
  }
  const chats: ChatSummary[] = [];
  for (const [contact, rows] of byContact) {
    rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const last = rows[rows.length - 1];
    const candidate = candidateForContact(schoolId, contact, rows);
    const profile = [...rows].reverse().find((m) => m.contact_name)?.contact_name;
    chats.push({
      contact,
      display: formatWhatsAppDisplay(contact),
      name: candidate?.name || profile || formatWhatsAppDisplay(contact),
      candidate: candidate ? { id: candidate.id, name: candidate.name, subject: candidate.applied_subject, status: candidate.status } : undefined,
      last: { text: messageText(last, templates), at: last.created_at, direction: directionOf(last), status: last.status },
      unread: rows.filter((m) => directionOf(m) === 'in' && !m.staff_read_at).length,
      window_expires_at: windowExpiry(schoolId, contact, rows, now),
      opted_out: optedOut(candidate?.id),
    });
  }
  const waiting = (c: ChatSummary) => (c.unread > 0 || (c.last.direction === 'in' && c.window_expires_at) ? 0 : 1);
  return chats.sort((a, b) => waiting(a) - waiting(b) || b.last.at.localeCompare(a.last.at));
}

export function getThread(schoolId: string, contact: string): WhatsAppMessageLog[] {
  return rowsFor(schoolId, contact);
}

/** Marks the teacher's messages in this chat as seen by the hiring team. */
export function markChatRead(schoolId: string, contact: string): void {
  const at = new Date().toISOString();
  for (const m of rowsFor(schoolId, contact)) {
    if (directionOf(m) === 'in' && !m.staff_read_at) db.updateWhatsAppMessage(m.id, { staff_read_at: at });
  }
}

export function unreadCount(schoolId: string): number {
  return db.getWhatsAppMessagesBySchool(schoolId).filter((m) => directionOf(m) === 'in' && !m.staff_read_at).length;
}

// --- Replies arriving from Meta ---

export interface InboundMessage {
  wa_message_id: string;
  from: string;
  at: string;
  profile_name?: string;
  text?: string;
  media?: WhatsAppMessageLog['media'];
}

/**
 * Which school a reply belongs to. A school with its own number is known from
 * the number the reply was sent to. Many schools share Edcruiter's number, so
 * there the school is the one that last messaged this teacher, or else the one
 * that has a teacher with this phone number.
 */
export function schoolForInbound(phoneNumberId: string | undefined, wabaId: string | undefined, from: string): School | undefined {
  const schools = db.getSchools();
  if (phoneNumberId) {
    const own = schools.find((s) => s.whatsapp_hiring?.provider === 'school_waba' && s.whatsapp_hiring.phone_number_id === phoneNumberId);
    if (own) return own;
  }
  if (wabaId) {
    const own = db.getSchoolByWabaId(wabaId);
    if (own && own.whatsapp_hiring?.provider === 'school_waba') return own;
  }
  const shared = new Set(schools.filter((s) => s.whatsapp_hiring?.provider === 'platform_shared').map((s) => s.id));
  const lastOut = db.getAllWhatsAppMessages()
    .filter((m) => m.to_e164 === from && shared.has(m.school_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (lastOut) return db.getSchoolById(lastOut.school_id);
  return db.findCandidateOnSharedWaba(from)?.school;
}

/** Saves a teacher's message, opens the 24-hour window and tells the hiring team. Safe to call twice for the same message. */
export function recordInbound(school: School, msg: InboundMessage): WhatsAppMessageLog | undefined {
  if (db.getWhatsAppMessageByWaId(msg.wa_message_id)) return undefined;
  const contact = toWhatsAppE164(`+${msg.from}`) || msg.from;
  const candidate = candidateForContact(school.id, contact);
  const previous = rowsFor(school.id, contact);
  const row = db.createWhatsAppMessage({
    id: `wam_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    school_id: school.id,
    candidate_id: candidate?.id,
    to_e164: contact,
    template_name: 'inbound',
    template_vars: [],
    wa_message_id: msg.wa_message_id,
    status: 'received',
    attempts: 0,
    direction: 'in',
    text: msg.text,
    media: msg.media,
    contact_name: msg.profile_name,
    created_at: msg.at,
    updated_at: new Date().toISOString(),
  });
  if (candidate) db.openMessageWindow(school.id, candidate.id, new Date(new Date(msg.at).getTime() + WINDOW_MS).toISOString());
  notifyReply(school, contact, candidate, msg, previous);
  return row;
}

/**
 * Tells the teacher's owner (or, with no owner, the hiring team) that a reply
 * came in. One notice per burst: not again while an earlier reply in this chat
 * is still unread.
 */
function notifyReply(school: School, contact: string, candidate: Candidate | undefined, msg: InboundMessage, previous: WhatsAppMessageLog[]): void {
  if (previous.some((m) => directionOf(m) === 'in' && !m.staff_read_at)) return;
  const owner = candidate ? db.getOwnership(candidate.id)?.owner : undefined;
  const users = db.getUsersBySchool(school.id).filter((u) => (owner ? u.id === owner.id : isHiringTeam(u.role)));
  const who = candidate?.name || msg.profile_name || formatWhatsAppDisplay(contact);
  const said = (msg.text || msg.media?.caption || (msg.media ? `sent a ${msg.media.kind}` : '')).slice(0, 140);
  for (const u of users) {
    db.addNotification({
      id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      school_id: school.id,
      user_id: u.id,
      kind: 'whatsapp_reply',
      title: `${who} replied on WhatsApp`,
      body: `${said ? `"${said}". ` : ''}You can reply freely for the next 24 hours.`,
      href: `/admin/chats?contact=${encodeURIComponent(contact)}`,
      created_at: new Date().toISOString(),
    });
  }
}

// --- Sending from the inbox ---

export type InboxSend =
  | { kind: 'text'; text: string }
  | { kind: 'template'; template: WaTemplate; bodyVars: string[]; headerVars: string[]; buttonVars: { index: number; text: string }[] };

/**
 * Every check WhatsApp and the school's own rules ask for, before a message
 * goes out. Returns why it cannot be sent, or null.
 */
export function sendBlockReason(schoolId: string, contact: string, candidateId: string | undefined, send: InboxSend, opts: { consentConfirmed?: boolean; now?: number } = {}): string | null {
  if (optedOut(candidateId)) return 'This teacher replied STOP and asked for no more WhatsApp messages.';
  if (send.kind === 'text') {
    if (!send.text.trim()) return 'Type a message.';
    if (send.text.length > 4096) return 'A WhatsApp message can be at most 4,096 characters.';
    if (!windowExpiry(schoolId, contact, undefined, opts.now)) return 'More than 24 hours have passed since this teacher last wrote (or they never have). Send a template instead.';
    return null;
  }
  const t = send.template;
  if (!t.sendable) return t.status === 'APPROVED' ? 'This template has a photo or document heading, which the inbox cannot attach yet.' : `This template is ${t.status.toLowerCase()} at Meta, not approved.`;
  for (let i = 0; i < t.bodyVars; i++) if (!send.bodyVars[i]?.trim()) return `Fill blank {{${i + 1}}} in the message.`;
  for (let i = 0; i < t.headerVars; i++) if (!send.headerVars[i]?.trim()) return 'Fill the blank in the heading.';
  for (const [i, b] of t.buttons.entries()) {
    if (b.urlHasVar && !send.buttonVars.find((v) => v.index === i)?.text.trim()) return `Fill the link for the "${b.text}" button.`;
  }
  if (!hasConsent(candidateId) && !opts.consentConfirmed) return 'consent_needed';
  const cap = Number(process.env.WHATSAPP_TIER_CAP) || 250;
  const recent = db.countRecentUniqueRecipients(schoolId, WINDOW_MS);
  const alreadyMessaged = db.getWhatsAppMessagesBySchool(schoolId).some((m) => m.to_e164 === contact && Date.now() - new Date(m.created_at).getTime() < WINDOW_MS);
  if (!alreadyMessaged && recent >= cap) return `This number has reached Meta's limit of ${cap} different people in 24 hours. Try again later.`;
  return null;
}

/** The words the teacher will see for a template with these values. */
export function previewTemplate(t: WaTemplate, bodyVars: string[], headerVars: string[] = []): string {
  const parts = [] as string[];
  if (t.header?.format === 'TEXT' && t.header.text) parts.push(`*${fillTemplate(t.header.text, headerVars)}*`);
  parts.push(fillTemplate(t.body, bodyVars));
  if (t.footer) parts.push(`_${t.footer}_`);
  return parts.join('\n\n');
}

export async function sendInboxMessage(params: {
  school: School;
  contact: string;
  candidateId?: string;
  sender: { id: string; name: string };
  send: InboxSend;
  consentConfirmed?: boolean;
}): Promise<{ ok: true; message: WhatsAppMessageLog } | { ok: false; error: string; consentNeeded?: boolean }> {
  const { school, contact, candidateId, send } = params;
  const blocked = sendBlockReason(school.id, contact, candidateId, send, { consentConfirmed: params.consentConfirmed });
  if (blocked === 'consent_needed') return { ok: false, consentNeeded: true, error: 'Confirm that this teacher agreed to get WhatsApp messages from the school.' };
  if (blocked) return { ok: false, error: blocked };

  if (send.kind === 'template' && params.consentConfirmed && candidateId && !hasConsent(candidateId)) {
    db.setConsent({ candidate_id: candidateId, channel: 'whatsapp', granted: true, source: 'school_attested', wording_version: 'inbox-v1', granted_at: new Date().toISOString() });
  }

  if (send.kind === 'text') {
    return sendFromInbox({ school, toE164: contact, candidateId, sender: params.sender, text: send.text.trim() });
  }
  const t = send.template;
  const template: InboxTemplateSend = {
    name: t.name,
    language: t.language,
    bodyVars: send.bodyVars.slice(0, t.bodyVars).map((v) => v.trim()),
    headerVars: send.headerVars.slice(0, t.headerVars).map((v) => v.trim()),
    buttonVars: send.buttonVars.filter((b) => t.buttons[b.index]?.urlHasVar).map((b) => ({ index: b.index, text: b.text.trim() })),
  };
  return sendFromInbox({ school, toE164: contact, candidateId, sender: params.sender, text: previewTemplate(t, template.bodyVars, template.headerVars), template });
}
