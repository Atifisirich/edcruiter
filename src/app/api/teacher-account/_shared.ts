import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError } from '@/lib/teacherAccounts/service';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import type { Teacher, TeacherStore } from '@/lib/teacherAccounts/types';

export const OFF_MESSAGE = 'Teacher accounts are not available right now.';

/** JSON that no browser or proxy may keep: these answers are about one person. */
export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Runs a handler with the account store: 503 when the feature is off, plain words when something fails. */
export async function withStore(handler: (store: TeacherStore) => Promise<NextResponse>): Promise<NextResponse> {
  try {
    const store = getTeacherStore();
    if (!store) return json({ error: OFF_MESSAGE }, 503);
    return await handler(store);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error('[teacher-account]', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

export function limit(req: NextRequest, label: string, max: number, windowMs: number): void {
  if (!checkRateLimit(req, `teacher-${label}`, { max, windowMs }).allowed) {
    throw new ApiError(429, 'Too many attempts. Please wait a while and try again.');
  }
}

export async function requireTeacher(req: NextRequest, store: TeacherStore): Promise<Teacher> {
  const teacher = await teacherFromRequest(req, store);
  if (!teacher) throw new ApiError(401, 'Sign in to your account to continue.');
  return teacher;
}

export async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}
