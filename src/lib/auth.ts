import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { db } from './db';
import { getCandidateSession, getSessionUser, getViewAsRole } from './session';
import { User, UserRole } from './types';
import { workspaceBlockReason } from './schoolStatus';
import { managementHas } from './capabilities';

/**
 * Authorization for API routes.
 *
 * Two distinct principals reach this app:
 *   - Staff  — signed in with Google, matched to a `User` record by email.
 *   - Candidates — issued a scoped cookie at login, able to see only themselves.
 *
 * Route handlers must call `requireStaff` or `requireCandidate` before touching
 * the database. `proxy.ts` gates page navigation, but it is a convenience for
 * humans, not a security boundary — every API route enforces its own access.
 */

/** Higher number wins. Used only for "at least this role" checks. */
const ROLE_RANK: Record<UserRole, number> = {
  REPORTING_MANAGER: 1,
  INSTITUTE_HEAD: 2,
  FINAL_DECISION_MAKER: 3,
  HR: 3,
  SCHOOL_ADMIN: 4,
  SUPER_ADMIN: 5
};

export type StaffContext = {
  user: User;
  /** null only for SUPER_ADMIN, who is not scoped to one tenant. */
  schoolId: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  /** Support mode: the role the platform owner is previewing the school as. `role` is that role while set. */
  viewingAs?: UserRole | null;
};

export type CandidateContext = {
  candidateId: string;
  schoolId: string;
};

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: 401 | 403,
    /** Set when management was refused something the school admin can allow (capabilities.ts). */
    public readonly capability?: string
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/**
 * Converts an AuthError into a response. Any other error is re-thrown so real
 * bugs still surface as 500s rather than being disguised as access failures.
 */
export function authErrorResponse(error: unknown): NextResponse | null {
  if (error instanceof AuthError) {
    return NextResponse.json({ error: error.message, ...(error.capability ? { capability: error.capability } : {}) }, { status: error.status });
  }
  return null;
}

export type NewSignupContext = {
  email: string;
  name: string;
};

/**
 * For self-serve tenant creation only: a signed-in Google session with no
 * existing User record. POST /api/schools uses this to let a first-time
 * visitor provision exactly one school and become its admin in the same
 * request. Anyone who already has a User record — any role, any school —
 * is not eligible here; this is first-time provisioning, not a way for an
 * existing school admin to spin up additional tenants through this route.
 */
export async function requireNewSignup(): Promise<NewSignupContext> {
  const session = await getSessionUser();
  if (!session?.email) {
    throw new AuthError('Sign in with Google to create a school.', 401);
  }
  if (db.getUserByEmail(session.email)) {
    throw new AuthError('This account is already linked to a school.', 403);
  }
  return { email: session.email, name: session.name || session.email };
}

/** Resolves the signed-in staff member, or null when not signed in / not a known user. */
export async function getStaffContext(): Promise<StaffContext | null> {
  const session = await getSessionUser();
  if (!session?.email) return null;

  const user = db.getUserByEmail(session.email);
  if (!user) return null;

  const isSuperAdmin = user.role === 'SUPER_ADMIN';
  // Support mode "view as": the platform owner previews a school as one of its roles, so every
  // route and page behaves exactly as it does for that role. Still a super admin for choosing the school.
  const viewAs = isSuperAdmin ? await getViewAsRole() : null;

  return {
    user,
    schoolId: user.school_id,
    role: viewAs ?? user.role,
    isSuperAdmin,
    viewingAs: viewAs
  };
}

/** Why a role was turned away, in words the person can act on. */
export function denialReason(role: UserRole, capability?: string): string {
  switch (role) {
    case 'FINAL_DECISION_MAKER':
      return capability
        ? "Management needs the school admin's permission for this. Ask for it and the admin can approve."
        : 'Management cannot do this. It is for the school admin.';
    case 'HR':
      return 'HR cannot do this. It is for the school admin. Ask them to do it or to change your access.';
    case 'REPORTING_MANAGER':
    case 'INSTITUTE_HEAD':
      return 'Reviewers can read reports and give their review, but cannot do this. It is for the school admin or HR.';
    default:
      return 'Your role does not have access to this. Ask the school admin.';
  }
}

/**
 * Requires a signed-in staff member, optionally of a minimum role or one of a
 * specific set. Throws `AuthError`, which route handlers turn into a response.
 */
export async function requireStaff(options?: {
  minRole?: UserRole;
  anyOf?: UserRole[];
  /** Read-only routes: also let school management in. */
  managementView?: boolean;
  /** The thing the school admin can allow management to do on this route (capabilities.ts). */
  capability?: string;
}): Promise<StaffContext> {
  const ctx = await getStaffContext();
  if (!ctx) {
    throw new AuthError('Sign in to continue.', 401);
  }

  // A route for the platform owner stays open to them while they preview a school as another role.
  const ownerRoute = ctx.isSuperAdmin && !!options?.anyOf?.includes('SUPER_ADMIN');
  // The principal is let in by managementView for reads only, so the request method is needed (set by proxy.ts).
  const method = ctx.role === 'INSTITUTE_HEAD' && options?.managementView ? ((await headers()).get('x-edc-method') ?? undefined) : undefined;
  if (!ownerRoute && !roleAllowed(ctx.role, options, method)) {
    throw new AuthError(denialReason(ctx.role, options?.capability), 403, ctx.role === 'FINAL_DECISION_MAKER' ? options?.capability : undefined);
  }

  return ctx;
}

/**
 * Whether a role passes a route's role rule. The platform owner (support mode)
 * may do whatever a school admin may, so a rule that lets the school admin in
 * lets the super admin in too.
 */
export function roleAllowed(role: UserRole, options?: { minRole?: UserRole; anyOf?: UserRole[]; managementView?: boolean }, method?: string): boolean {
  // Management sees everything the school does. A route that only reads passes managementView;
  // routes that change or delete anything never do, so management cannot.
  if (options?.managementView && role === 'FINAL_DECISION_MAKER') return true;
  // The principal (institute head) gets the same view, but only to look: reads, never a write.
  if (options?.managementView && role === 'INSTITUTE_HEAD' && (method === 'GET' || method === 'HEAD')) return true;
  const anyOf = options?.anyOf?.includes('SCHOOL_ADMIN') ? [...options.anyOf, 'SUPER_ADMIN' as UserRole] : options?.anyOf;
  if (anyOf && !anyOf.includes(role)) return false;
  if (options?.minRole && ROLE_RANK[role] < ROLE_RANK[options.minRole]) return false;
  return true;
}

/**
 * Resolves which school a staff request may act on.
 *
 * Ordinary staff are pinned to their own school and any `school_id` supplied by
 * the client is ignored — that parameter was previously the only thing standing
 * between one school and every other school's candidates. Only a super admin may
 * name a tenant, and must name one explicitly for tenant-scoped reads.
 */
export function resolveSchoolId(ctx: StaffContext, requested?: string | null): string {
  if (!ctx.isSuperAdmin) {
    if (!ctx.schoolId) {
      throw new AuthError('Your account is not linked to a school.', 403);
    }
    return ctx.schoolId;
  }

  const wanted = requested?.trim();
  if (!wanted) {
    throw new AuthError('school_id is required for platform administrators.', 403);
  }
  return wanted;
}

/** Requires staff who may act on `schoolId` specifically. */
/**
 * Throws unless the school has been approved. Call it before anything that
 * spends money (AI generation or scoring), sends messages, or is public.
 * Takes a school id rather than a session so candidate-facing routes, which
 * have no staff session, can use it too.
 */
export function assertSchoolActive(schoolId: string): void {
  const reason = workspaceBlockReason(db.getSchoolById(schoolId));
  if (reason) throw new AuthError(reason, 403);
}

export async function requireSchoolAccess(
  requested: string | null | undefined,
  options?: { minRole?: UserRole; anyOf?: UserRole[]; managementView?: boolean; capability?: string }
): Promise<StaffContext & { schoolId: string }> {
  // Management the school admin has allowed to do this one thing.
  if (options?.capability) {
    const peek = await getStaffContext();
    if (peek && peek.role === 'FINAL_DECISION_MAKER') {
      const schoolId = resolveSchoolId(peek, requested);
      if (managementHas(db.getSchoolById(schoolId), options.capability)) return { ...peek, schoolId };
    }
  }
  const ctx = await requireStaff(options);
  const schoolId = resolveSchoolId(ctx, requested);
  return { ...ctx, schoolId };
}

/** Requires a signed-in candidate. Optionally asserts it is a specific candidate. */
export async function requireCandidate(candidateId?: string): Promise<CandidateContext> {
  const session = await getCandidateSession();
  if (!session) {
    throw new AuthError('Sign in to continue your application.', 401);
  }

  if (candidateId && session.cid !== candidateId) {
    throw new AuthError('You can only access your own application.', 403);
  }

  return { candidateId: session.cid, schoolId: session.school_id };
}

/**
 * Allows either the candidate themselves or staff at the owning school.
 * Used by routes the candidate portal and the reviewer console share.
 */
export async function requireCandidateOrStaff(candidateId: string): Promise<
  { kind: 'candidate'; schoolId: string } | { kind: 'staff'; ctx: StaffContext; schoolId: string }
> {
  const candidateSession = await getCandidateSession();
  const staff = await getStaffContext();

  // A reviewer who has also opened this application as the candidate in the same
  // browser is still a reviewer: school-only pages (the report) must not refuse them.
  if (staff) {
    const candidate = db.getCandidateByIdPublic(candidateId);
    if (candidate && (staff.isSuperAdmin || staff.schoolId === candidate.school_id)) {
      return { kind: 'staff', ctx: staff, schoolId: candidate.school_id };
    }
  }

  if (candidateSession?.cid === candidateId) {
    return { kind: 'candidate', schoolId: candidateSession.school_id };
  }

  if (staff) {
    const candidate = db.getCandidateByIdPublic(candidateId);
    if (!candidate) {
      throw new AuthError('Candidate not found.', 403);
    }
    throw new AuthError('That candidate belongs to another school.', 403);
  }

  throw new AuthError('Sign in to continue.', 401);
}

/**
 * Writes an audit entry attributed to the principal that actually performed the
 * action. The previous hardcoded actor ids made the trail unusable as evidence.
 */
export function auditAsStaff(
  ctx: StaffContext,
  schoolId: string,
  entry: { action: string; resource: string; details: string }
) {
  db.addAuditLog({
    id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    school_id: schoolId,
    actor_id: ctx.user.id,
    actor_name: ctx.user.name,
    actor_role: ctx.role,
    action: entry.action,
    resource: entry.resource,
    details: entry.details,
    timestamp: new Date().toISOString()
  });
}
