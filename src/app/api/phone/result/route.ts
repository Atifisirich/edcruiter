import { NextRequest, NextResponse } from 'next/server';
import { after } from '@/lib/background';
import { db } from '@/lib/db';
import { isTestCall, phoneTokenOk, testCalls } from '@/lib/phoneCall';
import { voiceServerOk } from '@/lib/phoneServer';
import { finishLiveCall } from '@/lib/screeningCallService';
import { costOf, rateCard } from '@/lib/voice/cost';

interface Result {
  transcript?: { role?: string; text?: string }[];
  duration_sec?: number;
  usage?: { stt_sec?: number; tts_chars?: number; llm_in?: number; llm_out?: number; llm_cached?: number; stream_sec?: number };
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** The voice server posts the conversation here when an answered call ends. */
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const callId = url.searchParams.get('call') || '';
  if (!voiceServerOk(req) || !phoneTokenOk(callId, url.searchParams.get('token') || '')) {
    return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  }
  if (isTestCall(callId)) return testResult(req, callId);
  const call = db.getScreeningCall(callId);
  if (!call || call.mode !== 'live') return NextResponse.json({ error: 'Unknown call.' }, { status: 404 });
  if (call.status !== 'calling') return NextResponse.json({ ok: true, already: true });
  const body = (await req.json().catch(() => null)) as Result | null;
  if (!body) return NextResponse.json({ error: 'Expected JSON.' }, { status: 400 });

  const { usage, cost } = measure(body);
  const transcript = (Array.isArray(body.transcript) ? body.transcript : [])
    .filter((t) => typeof t?.text === 'string' && t.text.trim())
    .map((t) => ({ role: t.role === 'user' ? 'user' : 'agent', en_text: String(t.text) }));
  db.updateScreeningCall(call.id, { usage });

  after(() => finishLiveCall(call, {
    status: 'connected',
    interaction_transcript: transcript,
    duration: Math.round(n(body.duration_sec)),
    cost_inr: cost,
  }));
  return NextResponse.json({ ok: true, cost_inr: cost });
}

function measure(body: Result) {
  const u = body.usage ?? {};
  const usage = { stt_sec: n(u.stt_sec), tts_chars: n(u.tts_chars), llm_in: n(u.llm_in), llm_out: n(u.llm_out), llm_cached: n(u.llm_cached), stream_sec: n(u.stream_sec) };
  const cost = costOf({
    sttSeconds: usage.stt_sec, ttsChars: usage.tts_chars, llmInputTokens: usage.llm_in, llmOutputTokens: usage.llm_out,
    llmCachedTokens: usage.llm_cached, streamSeconds: usage.stream_sec, llmEstimated: false,
  }, rateCard('sarvam')).total;
  return { usage, cost };
}

async function testResult(req: NextRequest, callId: string) {
  const t = testCalls.get(callId);
  const body = (await req.json().catch(() => null)) as Result | null;
  if (!t || !body) return NextResponse.json({ error: 'Unknown test call.' }, { status: 404 });
  const { usage, cost } = measure(body);
  t.result = {
    transcript: (body.transcript ?? []).map((x) => ({ role: String(x.role), text: String(x.text ?? '') })),
    duration_sec: Math.round(n(body.duration_sec)),
    usage,
    cost_inr: cost,
  };
  return NextResponse.json({ ok: true, cost_inr: cost });
}
