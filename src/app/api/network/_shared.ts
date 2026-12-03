import { NextRequest, NextResponse } from 'next/server';
import { authErrorResponse } from '@/lib/auth';
import { getNetworkStore } from '@/lib/network/records';
import { ensureJobAlerts } from '@/lib/network/schools';
import { getPageStore, type PageStore } from '@/lib/network/store';
import type { NetworkStore } from '@/lib/network/types';
import { checkRateLimit } from '@/lib/rateLimit';
import { ApiError } from '@/lib/teacherAccounts/service';
import { teacherFromRequest } from '@/lib/teacherAccounts/session';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import type { Teacher, TeacherStore } from '@/lib/teacherAccounts/types';

export const OFF_MESSAGE = 'The teacher network is not available right now.';

/** These answers are about particular people and schools, so nothing may keep them. */
export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export interface Stores {
  net: NetworkStore;
  teachers: TeacherStore;
  pages: PageStore;
}

export async function withNetwork(handler: (s: Stores) => Promise<NextResponse>): Promise<NextResponse> {
  try {
    const net = getNetworkStore();
    const teachers = getTeacherStore();
    const pages = getPageStore();
    if (!net || !teachers || !pages) return json({ error: OFF_MESSAGE }, 503);
    ensureJobAlerts();
    return await handler({ net, teachers, pages });
  } catch (error) {
    const auth = authErrorResponse(error);
    if (auth) return auth;
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error('[network]', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

export async function requireTeacher(req: NextRequest, teachers: TeacherStore): Promise<Teacher> {
  const teacher = await teacherFromRequest(req, teachers);
  if (!teacher) throw new ApiError(401, 'Sign in to your teacher account to continue.');
  return teacher;
}

export function limit(req: NextRequest, label: string, max: number, windowMs: number): void {
  if (!checkRateLimit(req, `network-${label}`, { max, windowMs }).allowed) {
    throw new ApiError(429, 'Too many tries. Please wait a while and try again.');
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
