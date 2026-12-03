import { NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth';
import { ensureFairReminders } from '@/lib/fairs/reminders';
import { getFairStore } from '@/lib/fairs/store';
import type { FairStore } from '@/lib/fairs/types';
import { ApiError } from '@/lib/teacherAccounts/service';

export const OFF_MESSAGE = 'Hiring fairs are not available right now.';

/** These answers are about particular people and schools, so nothing may keep them. */
export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function withFairs(handler: (store: FairStore) => Promise<NextResponse>): Promise<NextResponse> {
  try {
    const store = getFairStore();
    if (!store) return json({ error: OFF_MESSAGE }, 503);
    ensureFairReminders();
    return await handler(store);
  } catch (error) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error('[fairs]', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** The site's own address, for links in emails. */
export function appUrlOf(req: Request): string {
  return process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
}
