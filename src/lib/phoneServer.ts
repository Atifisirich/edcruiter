import { timingSafeEqual } from 'crypto';
import { db } from './db';
import { ownCallsOn } from './phoneCall';

/** Whether screening calls go through Vobiz right now: the super admin switch, else the server setting. */
export function ownCallsNow(): boolean {
  return ownCallsOn(process.env, db.getCallEngine()?.engine);
}

/** The voice server proves itself with a shared secret, on top of each call's own token. */
export function voiceServerOk(req: Request): boolean {
  const secret = process.env.VOICE_SERVER_SECRET || '';
  if (!secret) return process.env.NODE_ENV !== 'production';
  const got = Buffer.from(req.headers.get('x-voice-secret') || '');
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}
