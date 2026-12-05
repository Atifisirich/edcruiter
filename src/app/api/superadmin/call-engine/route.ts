import { NextRequest, NextResponse } from 'next/server';
import { authErrorResponse, requireStaff } from '@/lib/auth';
import { db } from '@/lib/db';
import { vobizEnv } from '@/lib/phoneCall';
import { ownCallsNow } from '@/lib/phoneServer';
import { sarvamEnv } from '@/lib/screeningCall';

/** Which system runs AI screening calls: our own (Vobiz + Sarvam parts) or Sarvam's hosted voice agent. Platform owner only. */
function state() {
  const chosen = db.getCallEngine();
  return {
    engine: ownCallsNow() ? 'vobiz' : 'sarvam',
    ready: { vobiz: !!vobizEnv(), sarvam: !!sarvamEnv() },
    changed_by: chosen?.by ?? null,
    changed_at: chosen?.at ?? null,
  };
}

export async function GET() {
  try {
    await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    return NextResponse.json(state());
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not load the calling setting.' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const ctx = await requireStaff({ anyOf: ['SUPER_ADMIN'] });
    const body = (await req.json().catch(() => ({}))) as { engine?: string };
    if (body.engine !== 'vobiz' && body.engine !== 'sarvam') return NextResponse.json({ error: 'Choose vobiz or sarvam.' }, { status: 400 });
    if (body.engine === 'vobiz' && !vobizEnv()) return NextResponse.json({ error: 'Vobiz is not set up on the server.' }, { status: 400 });
    if (body.engine === 'sarvam' && !sarvamEnv()) return NextResponse.json({ error: "Sarvam's voice agent is not set up on the server." }, { status: 400 });
    db.saveCallEngine({ engine: body.engine, by: ctx.user.name, at: new Date().toISOString() });
    return NextResponse.json(state());
  } catch (error) {
    return authErrorResponse(error) ?? NextResponse.json({ error: 'Could not save the calling setting.' }, { status: 500 });
  }
}
