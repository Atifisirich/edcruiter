import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { recordInbound, schoolForInbound } from '@/lib/whatsappInbox';
import type { WhatsAppMessageLog } from '@/lib/types';

/**
 * Meta's callback for delivery receipts and inbound replies. Unauthenticated
 * by cookie/session — it is a public URL Meta posts to — so it authenticates
 * every POST by HMAC signature instead. Do not add session checks here; add
 * signature checks, which is the only thing that actually secures this route.
 */

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  if (
    params.get('hub.mode') === 'subscribe' &&
    verifyToken &&
    params.get('hub.verify_token') === verifyToken
  ) {
    return new Response(params.get('hub.challenge') || '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

function verifySignature(raw: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret || !signatureHeader) return false;

  const expected = 'sha256=' + createHmac('sha256', appSecret).update(raw).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const STOP_WORDS = new Set(['stop', 'unsubscribe', 'opt out', 'optout', 'remove me']);

type InboundMedia = { id?: string; mime_type?: string; caption?: string; filename?: string };
type InboundPayloadMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: InboundMedia; document?: InboundMedia; audio?: InboundMedia; video?: InboundMedia; sticker?: InboundMedia;
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  location?: { name?: string; address?: string; latitude?: number; longitude?: number };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
};

/** Minimal shape of a WhatsApp Cloud API webhook delivery — only the fields this route reads. */
interface WhatsAppWebhookPayload {
  entry?: {
    id?: string;
    changes?: {
      value?: {
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        statuses?: { id?: string; status?: string; errors?: { code?: number; title?: string }[] }[];
        messages?: InboundPayloadMessage[];
      };
    }[];
  }[];
}

export async function POST(req: NextRequest) {
  // Read the raw body — the signature is computed over the exact bytes Meta
  // sent, and re-serializing parsed JSON would not reliably reproduce them.
  const raw = await req.text();

  if (!verifySignature(raw, req.headers.get('x-hub-signature-256'))) {
    console.warn('WhatsApp webhook: signature did not match (check META_APP_SECRET).');
    return new Response('Bad signature', { status: 401 });
  }

  let payload: WhatsAppWebhookPayload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }

  // Processed before answering: on Cloud Run work left running after the
  // response may never finish, and a lost reply is worse than a slower ack.
  // Saving a message is quick, well inside Meta's timeout.
  try {
    await processWebhookPayload(payload);
  } catch (e) {
    console.error('WhatsApp webhook processing error:', e);
  }

  return NextResponse.json({ received: true });
}

async function processWebhookPayload(payload: WhatsAppWebhookPayload) {
  for (const entry of payload?.entry ?? []) {
    const wabaId: string | undefined = entry?.id;
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      if (!value) continue;

      for (const status of value.statuses ?? []) {
        await handleStatus(status);
      }
      for (const message of value.messages ?? []) {
        const profile = value.contacts?.find((c) => c.wa_id === message.from)?.profile?.name;
        handleInboundMessage(value.metadata?.phone_number_id, wabaId, message, profile);
      }
    }
  }
}

/** The words of an inbound message, whatever kind it is. */
function inboundText(m: InboundPayloadMessage): string | undefined {
  if (m.text?.body) return m.text.body;
  if (m.button?.text) return m.button.text;
  if (m.interactive) return m.interactive.button_reply?.title || m.interactive.list_reply?.title;
  if (m.location) return `Location: ${[m.location.name, m.location.address].filter(Boolean).join(', ') || `${m.location.latitude}, ${m.location.longitude}`}`;
  if (m.contacts?.length) return `Contact: ${m.contacts.map((c) => `${c.name?.formatted_name || ''} ${c.phones?.[0]?.phone || ''}`.trim()).join('; ')}`;
  if (m.type === 'reaction') return undefined;
  if (!['image', 'document', 'audio', 'video', 'sticker'].includes(m.type || '')) return `(A ${m.type || 'message'} WhatsApp cannot show here.)`;
  return undefined;
}

function inboundMedia(m: InboundPayloadMessage): WhatsAppMessageLog['media'] {
  const kind = m.type as NonNullable<WhatsAppMessageLog['media']>['kind'];
  if (!['image', 'document', 'audio', 'video', 'sticker'].includes(kind)) return undefined;
  const media = m[kind];
  if (!media?.id) return undefined;
  return { kind, media_id: media.id, mime: media.mime_type, filename: media.filename, caption: media.caption };
}

async function handleStatus(status: { id?: string; status?: string; errors?: { code?: number; title?: string }[] }) {
  if (!status?.id) return;
  const row = db.getWhatsAppMessageByWaId(status.id);
  if (!row) return;

  const mapped = { delivered: 'delivered', read: 'read', sent: 'sent', failed: 'failed' } as const;
  const next = mapped[(status.status as keyof typeof mapped) || 'sent'] ?? 'sent';

  const err = status.errors?.[0];
  db.updateWhatsAppMessage(row.id, {
    status: next,
    ...(err ? { error_code: err.code, error_title: err.title } : {})
  });

  // First real delivered/read receipt is what promotes a school's number
  // from "verified" to "live" — a claim the connect wizard should only make
  // once Meta has actually delivered something, not once a form was saved.
  if (next === 'delivered' || next === 'read') {
    const school = db.getSchoolById(row.school_id);
    if (school?.whatsapp_hiring && school.whatsapp_hiring.status !== 'live') {
      db.updateSchool(school.id, { whatsapp_hiring: { ...school.whatsapp_hiring, status: 'live' } });
    }
  }
}

function handleInboundMessage(phoneNumberId: string | undefined, wabaId: string | undefined, message: InboundPayloadMessage, profileName?: string) {
  if (!message?.from || !message.id) return;
  if (message.type === 'reaction') return;

  const school = schoolForInbound(phoneNumberId, wabaId, message.from);
  if (!school) {
    console.warn('WhatsApp webhook: a reply came from a number no school knows; not saved.');
    return;
  }

  const saved = recordInbound(school, {
    wa_message_id: message.id,
    from: message.from,
    at: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : new Date().toISOString(),
    profile_name: profileName,
    text: inboundText(message),
    media: inboundMedia(message),
  });
  if (!saved?.candidate_id) return;
  const candidate = db.getCandidateById(school.id, saved.candidate_id);
  if (!candidate) return;

  const text = (message.text?.body || '').trim().toLowerCase();
  if (STOP_WORDS.has(text)) {
    db.revokeConsent(candidate.id, 'whatsapp');
    db.addAuditLog({
      id: `audit_wa_optout_${Date.now()}`,
      school_id: school.id,
      actor_id: candidate.id,
      actor_name: candidate.name,
      actor_role: 'SCHOOL_ADMIN',
      action: 'WHATSAPP_OPT_OUT',
      resource: `Candidate: ${candidate.name}`,
      details: `Replied "${text}" — consent revoked, no further WhatsApp sends.`,
      timestamp: new Date().toISOString()
    });
  }
}
