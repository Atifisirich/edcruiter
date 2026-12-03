/**
 * What the teacher account screens send to and read from
 * /api/teacher-account. The shapes follow lib/teacherAccounts/DESIGN.md.
 */

import type { TeacherProfile } from '@/lib/teacherAccounts/types';

export type Me = { id: string; name: string; email: string | null; phone: string | null; email_verified: boolean; profile: TeacherProfile };
export type Claim = { school_name: string; name: string; email: string | null; phone_last4: string | null; linked: boolean; account_exists: boolean };
export type Application = {
  candidate_id: string;
  school_name: string;
  post: string;
  applied_on: string;
  status: 'Not started' | 'In progress' | 'Test completed' | 'Interview booked' | 'Closed';
  /** Set when the school sent an offer letter: the teacher answers it at /offer/<token>. */
  offer_token?: string;
};
export type AccountState = { enabled: boolean; account: Me | null; claim: Claim | null };

export class TeacherApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** One call. A refusal is thrown with the server's own words. */
export async function teacherApi<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/teacher-account${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new TeacherApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new TeacherApiError(data?.error || 'Something went wrong. Please try again.', res.status);
  return data as T;
}

/** Null when it could not be read, so optional extras can simply stay hidden. */
export function readAccountState(): Promise<AccountState | null> {
  return teacherApi<AccountState>('').catch(() => null);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}
