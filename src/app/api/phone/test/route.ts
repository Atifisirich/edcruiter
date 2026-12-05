import { NextRequest, NextResponse } from 'next/server';
import { isTestCall, placeVobizCall, testCalls, testCallVars, vobizEnv } from '@/lib/phoneCall';
import { voiceServerOk } from '@/lib/phoneServer';
import { toCallNumber } from '@/lib/screeningCall';

/**
 * For the owner only (the voice server's secret): ring a phone with a sample
 * screening call on our own pipeline, and read back how it went and what it
 * cost. Nothing is saved in any school's data.
 */
export async function POST(req: NextRequest) {
  if (!voiceServerOk(req)) return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  const env = vobizEnv();
  if (!env) return NextResponse.json({ error: 'Vobiz is not set up on the server.' }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { to?: string; language?: string };
  const to = toCallNumber(body.to);
  if (!to) return NextResponse.json({ error: 'Give a valid Indian mobile number.' }, { status: 400 });
  const id = `test-${Date.now().toString(36)}`;
  testCalls.set(id, { id, to, vars: testCallVars(body.language || 'English'), created_at: new Date().toISOString() });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  try {
    const vobizId = await placeVobizCall(env, { callId: id, phone: to, appUrl, maxMinutes: 3 });
    return NextResponse.json({ ok: true, id, vobiz_id: vobizId });
  } catch (e) {
    testCalls.delete(id);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Call failed.' }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  if (!voiceServerOk(req)) return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id') || '';
  const t = isTestCall(id) ? testCalls.get(id) : undefined;
  return t ? NextResponse.json(t) : NextResponse.json({ error: 'Unknown test call.' }, { status: 404 });
}
