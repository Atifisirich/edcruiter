import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { addInboundLead } from '@/lib/leadIntake';
import { sourceFromText } from '@/lib/leadSources';
import { intakeBySecret } from '@/lib/leadSourceStore';
import { checkRateLimit } from '@/lib/rateLimit';

/**
 * Inbound lead webhook, for Zapier, Make, a Google Ads lead form extension, or a
 * job portal's email-to-webhook. Public URL; the school's own key is the
 * only credential.
 *   POST   header "x-lead-key: <the school's key>"  (or "Authorization: Bearer <key>")
 *   body   { name, phone, email?, subject?, job?, source? }
 * The lead lands in the school's "Inbound leads" list, tagged with `source`
 * (for example "Naukri" or "Google Ads"). The same phone or email is never added twice.
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'lead-intake', { max: 120, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many requests. Try again in a minute.' }, { status: 429 });

  const auth = req.headers.get('authorization') ?? '';
  const key = req.headers.get('x-lead-key') ?? (auth.toLowerCase().startsWith('bearer ') ? auth.slice(7) : '');
  const cfg = intakeBySecret(key);
  if (!cfg) return NextResponse.json({ error: 'The lead key is missing or wrong.' }, { status: 401 });
  if (!db.getSchoolById(cfg.school_id)) return NextResponse.json({ error: 'School not found.' }, { status: 404 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Send the lead as JSON.' }, { status: 400 });
  const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');

  const { source, label } = sourceFromText(body.source);
  const job = text(body.job, 120);
  const result = addInboundLead(cfg.school_id, {
    name: text(body.name, 120),
    phone: text(body.phone, 20),
    email: text(body.email, 160),
    subject: text(body.subject, 80),
    answers: job ? [{ q: 'Job', a: job }] : undefined,
    source,
    label,
  });
  if (result.ok) return NextResponse.json({ ok: true, created: true }, { status: 201 });
  if (result.duplicate) return NextResponse.json({ ok: true, created: false, reason: result.error });
  return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
}
