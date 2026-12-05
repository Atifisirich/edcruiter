import { NextRequest, NextResponse } from 'next/server';
import { after } from '@/lib/background';
import { db } from '@/lib/db';
import { isTestCall, phoneTokenOk, statusFromHangup, testCalls } from '@/lib/phoneCall';
import { finishLiveCall } from '@/lib/screeningCallService';

/**
 * Vobiz posts here whenever a call ends. An answered call is closed by the
 * voice server's report instead, so only a call nobody answered is closed here.
 */
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const callId = url.searchParams.get('call') || '';
  if (!phoneTokenOk(callId, url.searchParams.get('token') || '')) return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const p: Record<string, string> = {};
  form?.forEach((v, k) => { if (typeof v === 'string') p[k] = v; });
  if (isTestCall(callId)) {
    const t = testCalls.get(callId);
    if (t) t.hangup = p;
    return NextResponse.json({ ok: true });
  }
  const call = db.getScreeningCall(callId);
  if (!call || call.status !== 'calling') return NextResponse.json({ ok: true });

  const status = statusFromHangup(p);
  // Answered: the voice server reports the conversation. If it never does, the stuck-call sweep closes it.
  if (status === 'completed' || call.connected_at) return NextResponse.json({ ok: true });

  const sarvamStatus = status === 'busy' ? 'busy' : status === 'no_answer' ? 'no_answer' : 'failed';
  after(() => finishLiveCall(call, { status: sarvamStatus, failure_reason: p.HangupCause || p.hangup_cause || undefined }));
  return NextResponse.json({ ok: true });
}
