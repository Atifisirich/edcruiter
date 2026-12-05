import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { answerXml, isTestCall, phoneTokenOk, testCalls, vobizEnv } from '@/lib/phoneCall';

/** Vobiz asks this when the candidate picks up: we answer "stream the call to the voice server". */
async function handle(req: NextRequest) {
  const url = new URL(req.url);
  const callId = url.searchParams.get('call') || '';
  const env = vobizEnv();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  const xmlOf = (body: string) => new Response(body, { headers: { 'Content-Type': 'application/xml' } });
  if (env && isTestCall(callId) && phoneTokenOk(callId, url.searchParams.get('token') || '')) {
    const t = testCalls.get(callId);
    if (!t) return xmlOf('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
    t.answered_at = new Date().toISOString();
    return xmlOf(answerXml(env, callId, appUrl));
  }
  const call = phoneTokenOk(callId, url.searchParams.get('token') || '') ? db.getScreeningCall(callId) : null;
  const xml = (body: string) => new Response(body, { headers: { 'Content-Type': 'application/xml' } });
  if (!env || !call || call.status !== 'calling') return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  db.updateScreeningCall(call.id, { connected_at: new Date().toISOString() });
  return xml(answerXml(env, call.id, appUrl));
}

export const POST = handle;
export const GET = handle;
