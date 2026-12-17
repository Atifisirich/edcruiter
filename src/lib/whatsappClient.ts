import { db } from './db';
import { decryptSecret } from './secrets';
import { School, WhatsAppMessageLog } from './types';
import { toWhatsAppE164 } from './whatsapp';

/**
 * WhatsApp Cloud API client. Every send goes through `sendTemplateMessage` or
 * `sendFreeformMessage`, both of which:
 *   1. write a log row as `queued` before calling Meta, so a crash mid-send
 *      still leaves a record and something a retry can find;
 *   2. check consent and, for templates, the rolling 24h unique-recipient
 *      cap, so a bulk import cannot exceed what a new number is allowed to
 *      send or message someone who never agreed to be contacted;
 *   3. read the structured error body Meta returns on failure and store the
 *      real code and title, rather than collapsing every outcome to a
 *      boolean the previous `/api/whatsapp/invite` route did with
 *      `delivery = res.ok ? 'sent' : 'queued'`.
 *
 * See docs and the field build order in the WhatsApp runbook. Category and
 * copy rules (a template must not start/end on a variable, adjacent
 * variables are rejected, etc.) are enforced by Meta at template-approval
 * time, not here.
 */

const GRAPH_VERSION = 'v21.0';

export type TemplateName =
  | 'assessment_invite'
  | 'stage_reminder'
  | 'shortlisted'
  | 'round_scheduled'
  | 'interview_reminder'
  | 'offer_released'
  | 'application_outcome'
  | 'fair_interview_reminder'
  | 'job_alert';

export const TEMPLATE_CATALOG: Record<TemplateName, { bodyParams: number; hasUrlButton: boolean; category: 'UTILITY' }> = {
  // {{1}} name, {{2}} school, {{3}} subject, {{4}} application ID (the invite
  // code). The approved wording must not call {{4}} a "sign-in code" or
  // "reference": Meta's template classifier treated that phrasing as an
  // Authentication message and refused it as Utility.
  assessment_invite: { bodyParams: 4, hasUrlButton: true, category: 'UTILITY' },
  stage_reminder: { bodyParams: 3, hasUrlButton: true, category: 'UTILITY' },
  shortlisted: { bodyParams: 3, hasUrlButton: true, category: 'UTILITY' },
  round_scheduled: { bodyParams: 4, hasUrlButton: true, category: 'UTILITY' },
  // {{1}} name, {{2}} round, {{3}} interviewer, {{4}} when (for example "tomorrow at 10:30 AM").
  interview_reminder: { bodyParams: 4, hasUrlButton: true, category: 'UTILITY' },
  offer_released: { bodyParams: 4, hasUrlButton: true, category: 'UTILITY' },
  // {{1}} name, {{2}} school, {{3}} subject. No button: nothing left to open.
  application_outcome: { bodyParams: 3, hasUrlButton: false, category: 'UTILITY' },
  // Hiring fairs, sent from the platform number. {{1}} name, {{2}} school, {{3}} when.
  // The button opens https://<site>/fairs/{{1}}, where {{1}} is the fair's web name.
  fair_interview_reminder: { bodyParams: 3, hasUrlButton: true, category: 'UTILITY' },
  // Job alerts for teachers who asked for them, from the platform number.
  // {{1}} name, {{2}} job title, {{3}} school, {{4}} city.
  // The button opens https://<site>/jobs/{{1}}, where {{1}} is the job id.
  job_alert: { bodyParams: 4, hasUrlButton: true, category: 'UTILITY' },
};

export class WhatsAppConfigError extends Error {}

export type Credentials = { phoneNumberId: string; token: string };

/**
 * Resolves the phone number ID and access token to send as. A school on the
 * shared platform number falls back to WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID;
 * a school with its own WABA decrypts its stored token. Throws rather than
 * silently sending from the wrong identity.
 */
export function resolveCredentials(school: School): Credentials {
  const wa = school.whatsapp_hiring;
  if (!wa) {
    throw new WhatsAppConfigError('This school has not connected a WhatsApp number yet.');
  }

  if (wa.provider === 'school_waba') {
    // A school's own number that sits in Edcruiter's Meta business needs no
    // token of its own: the platform's system-user token can send for it.
    const token = wa.token_encrypted ? decryptSecret(wa.token_encrypted) : process.env.WHATSAPP_TOKEN;
    if (!wa.phone_number_id || !token) {
      throw new WhatsAppConfigError('WhatsApp credentials are incomplete for this school.');
    }
    return { phoneNumberId: wa.phone_number_id, token };
  }

  const phoneNumberId = wa.phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_TOKEN;
  if (!phoneNumberId || !token) {
    throw new WhatsAppConfigError('The platform WhatsApp number is not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID).');
  }
  return { phoneNumberId, token };
}

type GraphResult =
  | { ok: true; waMessageId: string }
  | { ok: false; code: number; title: string };

async function callGraph(creds: Credentials, body: Record<string, unknown>): Promise<GraphResult> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = (json as { error?: { code?: number; message?: string; error_data?: { details?: string } } }).error;
    return {
      ok: false,
      code: err?.code ?? res.status,
      title: err?.error_data?.details || err?.message || `HTTP ${res.status}`
    };
  }

  const waMessageId = (json as { messages?: { id?: string }[] }).messages?.[0]?.id;
  return waMessageId ? { ok: true, waMessageId } : { ok: false, code: 0, title: 'No message id returned' };
}

async function startLogRow(
  school: School,
  candidateId: string | undefined,
  toE164: string,
  templateName: string,
  templateVars: string[]
): Promise<WhatsAppMessageLog> {
  return db.createWhatsAppMessage({
    id: `wam_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    school_id: school.id,
    candidate_id: candidateId,
    to_e164: toE164,
    template_name: templateName,
    template_vars: templateVars,
    status: 'queued',
    attempts: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

async function finishLogRow(row: WhatsAppMessageLog, result: GraphResult) {
  if (result.ok) {
    db.updateWhatsAppMessage(row.id, { status: 'sent', wa_message_id: result.waMessageId, attempts: row.attempts + 1 });
  } else {
    db.updateWhatsAppMessage(row.id, {
      status: 'failed',
      error_code: result.code,
      error_title: result.title,
      attempts: row.attempts + 1
    });
  }
}

export type SendOutcome =
  | { ok: true; waMessageId: string }
  | { ok: false; reason: 'no_consent' | 'rate_limited' | 'graph_error' | 'no_test'; detail?: string };

/**
 * Sends a pre-approved template message. Gated on consent and on the
 * school's rolling 24h unique-recipient count against `tierCap` — pass the
 * current messaging tier's limit; callers that don't track it yet can pass a
 * conservative default (250, the tier-0 floor) rather than omitting the check.
 */
export async function sendTemplateMessage(params: {
  school: School;
  candidateId?: string;
  toRaw: string;
  template: TemplateName;
  bodyParams: string[];
  buttonParam?: string;
  languageCode?: string;
  tierCap?: number;
  skipConsentCheck?: boolean;
}): Promise<SendOutcome> {
  const to = toWhatsAppE164(params.toRaw);
  if (!to) {
    return { ok: false, reason: 'graph_error', detail: 'Invalid phone number.' };
  }

  if (!params.skipConsentCheck && params.candidateId) {
    const consent = db.getConsent(params.candidateId, 'whatsapp');
    if (!consent?.granted) {
      await startLogRowAndMarkSkipped(params.school, params.candidateId, to, params.template, params.bodyParams);
      return { ok: false, reason: 'no_consent' };
    }
  }

  // 250 is where every new business starts; set WHATSAPP_TIER_CAP once Meta
  // raises the limit (Messaging limits in WhatsApp Manager shows the current one).
  const cap = params.tierCap ?? (Number(process.env.WHATSAPP_TIER_CAP) || 250);
  if (db.countRecentUniqueRecipients(params.school.id, 24 * 60 * 60_000) >= cap) {
    return { ok: false, reason: 'rate_limited', detail: `24h unique-recipient cap of ${cap} reached for this number.` };
  }

  const spec = TEMPLATE_CATALOG[params.template];
  if (params.bodyParams.length !== spec.bodyParams) {
    return { ok: false, reason: 'graph_error', detail: `${params.template} expects ${spec.bodyParams} body parameters, got ${params.bodyParams.length}.` };
  }

  const row = await startLogRow(params.school, params.candidateId, to, params.template, params.bodyParams);

  let creds: Credentials;
  try {
    creds = resolveCredentials(params.school);
  } catch (e) {
    const detail = e instanceof Error ? e.message : 'WhatsApp is not configured.';
    db.updateWhatsAppMessage(row.id, { status: 'failed', error_title: detail, attempts: 1 });
    return { ok: false, reason: 'graph_error', detail };
  }

  const components: Record<string, unknown>[] = [
    { type: 'body', parameters: params.bodyParams.map((text) => ({ type: 'text', text })) }
  ];
  if (spec.hasUrlButton && params.buttonParam) {
    components.push({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: params.buttonParam }]
    });
  }

  const result = await callGraph(creds, {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: params.template,
      language: { code: params.languageCode || 'en' },
      components
    }
  });

  await finishLogRow(row, result);

  return result.ok
    ? { ok: true, waMessageId: result.waMessageId }
    : { ok: false, reason: 'graph_error', detail: result.title };
}

/**
 * Sends a template from the platform's own number, for messages that belong to
 * no school (hiring fairs). The caller checks the person agreed to WhatsApp.
 */
export async function sendPlatformTemplate(params: {
  toRaw: string;
  template: TemplateName;
  bodyParams: string[];
  buttonParam?: string;
}): Promise<SendOutcome> {
  const to = toWhatsAppE164(params.toRaw);
  if (!to) return { ok: false, reason: 'graph_error', detail: 'Invalid phone number.' };
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_TOKEN;
  if (!phoneNumberId || !token) return { ok: false, reason: 'graph_error', detail: 'The platform WhatsApp number is not configured.' };
  const spec = TEMPLATE_CATALOG[params.template];
  if (params.bodyParams.length !== spec.bodyParams) {
    return { ok: false, reason: 'graph_error', detail: `${params.template} expects ${spec.bodyParams} body parameters.` };
  }
  const components: Record<string, unknown>[] = [{ type: 'body', parameters: params.bodyParams.map((text) => ({ type: 'text', text })) }];
  if (spec.hasUrlButton && params.buttonParam) {
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: params.buttonParam }] });
  }
  const result = await callGraph({ phoneNumberId, token }, {
    messaging_product: 'whatsapp', to, type: 'template', template: { name: params.template, language: { code: 'en' }, components },
  });
  return result.ok ? { ok: true, waMessageId: result.waMessageId } : { ok: false, reason: 'graph_error', detail: result.title };
}

/** Sends free-form text — only valid while `db.isWindowOpen` is true for this candidate. */
export async function sendFreeformMessage(params: {
  school: School;
  candidateId: string;
  toRaw: string;
  text: string;
}): Promise<SendOutcome> {
  const to = toWhatsAppE164(params.toRaw);
  if (!to) {
    return { ok: false, reason: 'graph_error', detail: 'Invalid phone number.' };
  }
  if (!db.isWindowOpen(params.school.id, params.candidateId)) {
    return { ok: false, reason: 'graph_error', detail: 'No open 24h conversation window — send a template instead.' };
  }

  const row = await startLogRow(params.school, params.candidateId, to, 'freeform', [params.text]);

  let creds: Credentials;
  try {
    creds = resolveCredentials(params.school);
  } catch (e) {
    const detail = e instanceof Error ? e.message : 'WhatsApp is not configured.';
    db.updateWhatsAppMessage(row.id, { status: 'failed', error_title: detail, attempts: 1 });
    return { ok: false, reason: 'graph_error', detail };
  }

  const result = await callGraph(creds, {
    messaging_product: 'whatsapp',
    to,
    type: 'text',
    text: { body: params.text }
  });

  await finishLogRow(row, result);

  return result.ok
    ? { ok: true, waMessageId: result.waMessageId }
    : { ok: false, reason: 'graph_error', detail: result.title };
}

async function startLogRowAndMarkSkipped(
  school: School,
  candidateId: string,
  toE164: string,
  templateName: string,
  templateVars: string[]
) {
  const row = await startLogRow(school, candidateId, toE164, templateName, templateVars);
  db.updateWhatsAppMessage(row.id, { status: 'skipped_no_consent' });
}

/**
 * The connect wizard's "send a test message". It sends the approved
 * `assessment_invite` template with obvious sample values, because Meta's
 * built-in `hello_world` can only be sent from Meta's own public test numbers
 * and is refused (#131058) from a real business number. The button opens a link
 * that does not exist, so the test cannot sign anyone in. Never used for a real
 * candidate (see /api/whatsapp/test-send).
 */
export async function sendTestInvite(creds: Credentials, toRaw: string, schoolName: string): Promise<GraphResult> {
  const to = toWhatsAppE164(toRaw);
  if (!to) return { ok: false, code: 0, title: 'Invalid phone number.' };
  return callGraph(creds, {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: 'assessment_invite',
      language: { code: 'en' },
      components: [
        { type: 'body', parameters: ['Test teacher', schoolName.trim() || 'Your school', 'Test subject', 'EDC-TEST-0000'].map((text) => ({ type: 'text', text })) },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'test' }] },
      ],
    },
  });
}

/** Calls the Graph API's phone-number lookup to verify credentials actually work. */
export async function verifyPhoneNumber(creds: Credentials): Promise<
  | { ok: true; displayName: string; qualityRating: string; verifiedName?: string }
  | { ok: false; detail: string }
> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${creds.phoneNumberId}?fields=verified_name,display_phone_number,quality_rating`,
      { headers: { Authorization: `Bearer ${creds.token}` } }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = (json as { error?: { message?: string } }).error;
      return { ok: false, detail: err?.message || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      displayName: (json as { display_phone_number?: string }).display_phone_number || '',
      qualityRating: (json as { quality_rating?: string }).quality_rating || 'UNKNOWN',
      verifiedName: (json as { verified_name?: string }).verified_name
    };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : 'Network error contacting Meta.' };
  }
}

// --- The WhatsApp inbox: typed replies and any approved template, sent by a person on the hiring team. ---

/** The WhatsApp Business Account a school's templates live in: its own, or Edcruiter's shared one. */
export function wabaIdFor(school: School): string | undefined {
  const wa = school.whatsapp_hiring;
  if (!wa) return undefined;
  return wa.provider === 'school_waba' ? wa.waba_id : process.env.WHATSAPP_WABA_ID;
}

/** A read from Meta's Graph API with this school's token. */
export async function graphGet<T>(creds: Credentials, path: string): Promise<{ ok: true; data: T } | { ok: false; title: string }> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, { headers: { Authorization: `Bearer ${creds.token}` } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (json as { error?: { message?: string; error_user_msg?: string } }).error;
    return { ok: false, title: err?.error_user_msg || err?.message || `HTTP ${res.status}` };
  }
  return { ok: true, data: json as T };
}

/** A write to Meta's Graph API with this school's token. */
export async function graphPost<T>(creds: Credentials, path: string, body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; title: string }> {
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (json as { error?: { message?: string; error_user_msg?: string; error_data?: { details?: string } } }).error;
    return { ok: false, title: err?.error_user_msg || err?.error_data?.details || err?.message || `HTTP ${res.status}` };
  }
  return { ok: true, data: json as T };
}

export interface InboxTemplateSend {
  name: string;
  language: string;
  bodyVars: string[];
  headerVars?: string[];
  /** Values for URL buttons that end in a variable, by the button's position. */
  buttonVars?: { index: number; text: string }[];
}

/**
 * Sends one message from the inbox and logs it with its words and sender.
 * The caller has already checked the 24-hour window, consent and the daily
 * limit (see whatsappInbox.ts); this only talks to Meta and keeps the record.
 */
export async function sendFromInbox(params: {
  school: School;
  toE164: string;
  candidateId?: string;
  sender: { id: string; name: string };
  /** The words as the teacher will see them. */
  text: string;
  template?: InboxTemplateSend;
}): Promise<{ ok: true; message: WhatsAppMessageLog } | { ok: false; error: string }> {
  let creds: Credentials;
  try {
    creds = resolveCredentials(params.school);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'WhatsApp is not set up for this school.' };
  }

  const t = params.template;
  const row = await startLogRow(params.school, params.candidateId, params.toE164, t ? t.name : 'freeform', t ? t.bodyVars : [params.text]);
  db.updateWhatsAppMessage(row.id, { direction: 'out', text: params.text, sender: params.sender });

  let body: Record<string, unknown>;
  if (t) {
    const components: Record<string, unknown>[] = [];
    if (t.headerVars?.length) components.push({ type: 'header', parameters: t.headerVars.map((text) => ({ type: 'text', text })) });
    if (t.bodyVars.length) components.push({ type: 'body', parameters: t.bodyVars.map((text) => ({ type: 'text', text })) });
    for (const b of t.buttonVars ?? []) {
      components.push({ type: 'button', sub_type: 'url', index: String(b.index), parameters: [{ type: 'text', text: b.text }] });
    }
    body = { messaging_product: 'whatsapp', to: params.toE164, type: 'template', template: { name: t.name, language: { code: t.language }, ...(components.length ? { components } : {}) } };
  } else {
    body = { messaging_product: 'whatsapp', to: params.toE164, type: 'text', text: { body: params.text, preview_url: true } };
  }

  const result = await callGraph(creds, body);
  await finishLogRow({ ...row, attempts: 0 }, result);
  const saved = db.getWhatsAppMessagesBySchool(params.school.id).find((m) => m.id === row.id)!;
  return result.ok ? { ok: true, message: saved } : { ok: false, error: friendlyGraphError(result.code, result.title) };
}

/** Meta's error, in words a recruiter can act on. */
export function friendlyGraphError(code: number, title: string): string {
  if (code === 131047) return 'More than 24 hours have passed since the teacher last wrote. Send a template instead.';
  if (code === 131026) return 'This number cannot receive WhatsApp messages (it may not be on WhatsApp).';
  if (code === 131056) return 'Too many messages to this number in a short time. Wait a little and try again.';
  if (code === 132001) return 'Meta does not have this template in that language, or it is not approved yet.';
  if (code === 132000) return 'The template needs a different number of values. Fill every blank.';
  if (code === 131051) return 'This kind of message is not supported.';
  if (code === 190) return 'The WhatsApp access token has expired. Reconnect WhatsApp in settings.';
  return title || 'WhatsApp did not accept the message.';
}
