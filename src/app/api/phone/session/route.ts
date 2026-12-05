import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { isTestCall, phoneTokenOk, screeningPrompt, testCalls } from '@/lib/phoneCall';
import { voiceServerOk } from '@/lib/phoneServer';

/** The voice server reads the call's instructions here once the candidate has answered. */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const callId = url.searchParams.get('call') || '';
  if (!voiceServerOk(req) || !phoneTokenOk(callId, url.searchParams.get('token') || '')) {
    return NextResponse.json({ error: 'Not authorised.' }, { status: 401 });
  }
  const vars = isTestCall(callId) ? testCalls.get(callId)?.vars : undefined;
  const call = vars ? null : db.getScreeningCall(callId);
  if (!vars && (!call || call.status !== 'calling' || !call.phone_vars)) return NextResponse.json({ error: 'No such call in progress.' }, { status: 404 });
  const v = (vars ?? call!.phone_vars)!;
  return NextResponse.json({
    system: screeningPrompt(v),
    language: v.language || 'English',
    max_minutes: Number(v.max_minutes) || 5,
    hints: [v.candidate_name, v.school_name, 'B.Ed', 'CBSE', 'ICSE', 'CTET'].filter(Boolean),
  });
}
