import { NextResponse } from 'next/server';

/** Vobiz reports the audio stream starting and stopping. Nothing to do; kept so it gets a quick answer. */
export async function POST() {
  return NextResponse.json({ ok: true });
}
