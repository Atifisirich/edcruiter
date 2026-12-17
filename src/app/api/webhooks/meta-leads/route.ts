import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { addInboundLead } from '@/lib/leadIntake';
import { leadFromMetaFields, sourceFromText, type MetaFieldData } from '@/lib/leadSources';
import { metaForPage } from '@/lib/leadSourceStore';

/**
 * Facebook / Instagram Lead Ads. Meta posts here when someone fills in a lead form.
 * Public URL, so every POST is checked by its HMAC signature (same rule as the
 * WhatsApp webhook) — never add a session check here.
 *
 * Environment variable names (values are never in code):
 *   META_LEADS_VERIFY_TOKEN        the token typed into Meta's webhook setup (GET check)
 *   META_APP_SECRET                signs every POST (shared with the WhatsApp webhook)
 *   META_LEADS_PAGE_ACCESS_TOKEN   optional: lets us read the form answers from Meta when the
 *                                  post only carries a lead id. Without it nothing is fetched
 *                                  from Meta, and only posts that already contain the answers
 *                                  (for example forwarded by Zapier/Make) become leads.
 * Which school gets a lead is decided by the page (and form) it was connected to
 * on the Lead sources page.
 */

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = process.env.META_LEADS_VERIFY_TOKEN;
  if (p.get('hub.mode') === 'subscribe' && token && p.get('hub.verify_token') === token) {
    return new Response(p.get('hub.challenge') || '', { status: 200 });
  }
  return new Response('Forbidden', { status: 403 });
}

function signatureOk(raw: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

interface LeadgenValue { leadgen_id?: string; page_id?: string; form_id?: string; field_data?: MetaFieldData[]; platform?: string }
interface Payload { entry?: { id?: string; changes?: { field?: string; value?: LeadgenValue }[] }[] }

async function fieldsFor(value: LeadgenValue): Promise<MetaFieldData[] | null> {
  if (Array.isArray(value.field_data) && value.field_data.length) return value.field_data;
  const token = process.env.META_LEADS_PAGE_ACCESS_TOKEN;
  if (!token || !value.leadgen_id) return null;
  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(value.leadgen_id)}?fields=field_data`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { field_data?: MetaFieldData[] };
    return data.field_data ?? null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get('x-hub-signature-256'))) {
    console.warn('Meta leads webhook: signature did not match (check META_APP_SECRET).');
    return new Response('Bad signature', { status: 401 });
  }
  let payload: Payload;
  try { payload = JSON.parse(raw); } catch { return new Response('Bad request', { status: 400 }); }

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== 'leadgen') continue;
      const value = change.value ?? {};
      const pageId = String(value.page_id ?? entry.id ?? '');
      const conn = pageId ? metaForPage(pageId, value.form_id) : undefined;
      if (!conn || !db.getSchoolById(conn.school_id)) { console.warn(`Meta leads webhook: page ${pageId} is not connected to a school.`); continue; }
      const fields = await fieldsFor(value);
      if (!fields) { console.warn('Meta leads webhook: no form answers available (set META_LEADS_PAGE_ACCESS_TOKEN).'); continue; }
      const parsed = leadFromMetaFields(fields);
      const label = value.platform === 'ig' || value.platform === 'instagram' ? 'Instagram ad' : 'Facebook ad';
      const result = addInboundLead(conn.school_id, { ...parsed, source: sourceFromText('meta').source, label });
      if (!result.ok && !result.duplicate) console.warn(`Meta leads webhook: lead not added (${result.error})`);
    }
  }
  // Always answer 200 once the signature is right, so Meta does not keep retrying.
  return new Response('ok', { status: 200 });
}
