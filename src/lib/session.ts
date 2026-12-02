import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'edcruiter_session';
export const OAUTH_STATE_COOKIE = 'edcruiter_oauth_state';
export const CANDIDATE_COOKIE = 'edcruiter_candidate';
/** Support mode: the role the platform owner is previewing a school as. Only honoured for a super admin. */
export const VIEW_AS_COOKIE = 'edcruiter_view_as';

/** The levels the platform owner can preview a workspace as. */
export const VIEW_AS_ROLES = ['SCHOOL_ADMIN', 'HR', 'REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'] as const;

export const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7;

/** Cookie settings for a staff sign-in, shared by Google and email-and-password sign-in. */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

export type SessionUser = {
  sub: string;
  email: string;
  name: string;
  picture?: string;
  exp: number;
};

/**
 * A candidate's own session. Deliberately narrow: it carries the single
 * application it grants access to, so possession of the cookie can never be
 * used to read another candidate's record.
 */
export type CandidateSession = {
  cid: string;
  school_id: string;
  exp: number;
};

function authSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error('AUTH_SECRET is not set');
  }
  return secret;
}

function sign(value: string) {
  return createHmac('sha256', authSecret()).update(value).digest('base64url');
}

export function createSessionToken(user: Omit<SessionUser, 'exp'>, maxAgeSec = 60 * 60 * 24 * 7) {
  const payload: SessionUser = { ...user, exp: Math.floor(Date.now() / 1000) + maxAgeSec };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

export function readSessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;
  const expected = sign(encoded);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionUser;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!payload.email || !payload.sub) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function getViewAsRole(): Promise<(typeof VIEW_AS_ROLES)[number] | null> {
  const jar = await cookies();
  const value = jar.get(VIEW_AS_COOKIE)?.value;
  return (VIEW_AS_ROLES as readonly string[]).includes(value ?? '') ? (value as (typeof VIEW_AS_ROLES)[number]) : null;
}

export async function getSessionUser() {
  const jar = await cookies();
  return readSessionToken(jar.get(SESSION_COOKIE)?.value);
}

/**
 * A signed, expiring token for one specific purpose, such as "this link lets
 * the owner of this email address choose a password". The purpose is part of
 * what is signed, so a token made for one job can never be used for another.
 */
export function createPurposeToken(purpose: string, data: Record<string, string>, maxAgeSec: number): string {
  const payload = { ...data, p: purpose, exp: Math.floor(Date.now() / 1000) + maxAgeSec };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

export function readPurposeToken(token: string | undefined, purpose: string): Record<string, string> | null {
  if (!token) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(encoded));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (payload.p !== purpose) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    const data: Record<string, string> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (k !== 'p' && k !== 'exp' && typeof v === 'string') data[k] = v;
    }
    return data;
  } catch {
    return null;
  }
}

export function newOAuthState() {
  return randomBytes(16).toString('hex');
}

/**
 * Signs a candidate session token the same way as the staff session: an
 * HMAC-SHA256-signed, base64url payload with an expiry, checked with a
 * constant-time comparison so cookie forgery and timing attacks both fail.
 */
export function createCandidateToken(session: Omit<CandidateSession, 'exp'>, maxAgeSec = 60 * 60 * 24 * 3) {
  const payload: CandidateSession = { ...session, exp: Math.floor(Date.now() / 1000) + maxAgeSec };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

/**
 * Mints the short-lived token a WhatsApp/email invite button links to
 * (see /api/candidates/magic-login). 30 minutes: long enough to click a
 * message shortly after it arrives, short enough that a forwarded or
 * screenshotted WhatsApp message stops being useful quickly. On successful
 * use the magic-login route issues a normal 3-day session cookie — this
 * token is never itself persisted as one.
 */
// Default is short (a link forwarded or screenshotted should stop working fast).
// Invites sent on WhatsApp pass a longer value, because a teacher may tap the
// button the next day and the alternative is a login screen they cannot pass
// without the code.
export function createCandidateMagicLinkToken(candidateId: string, schoolId: string, maxAgeSec: number = 30 * 60): string {
  return createCandidateToken({ cid: candidateId, school_id: schoolId }, maxAgeSec);
}

export function readCandidateToken(token: string | undefined): CandidateSession | null {
  if (!token) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;
  const expected = sign(encoded);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CandidateSession;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!payload.cid || !payload.school_id) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function getCandidateSession() {
  const jar = await cookies();
  return readCandidateToken(jar.get(CANDIDATE_COOKIE)?.value);
}
