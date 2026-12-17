import type { UserRole } from './types';

/**
 * Who may do what inside a school.
 *
 *   School admin  management. Everything, and the only one who deletes or
 *                 changes existing data, manages the team, and sets up rounds.
 *   HR            the day-to-day hiring work: vacancies, adding and inviting
 *                 candidates, tests, scheduling, the shortlist, the offer.
 *   Reviewer      reads reports and gives a yes or no, with their opinion, in
 *                 the rounds their role is assigned to (see reviewRounds.ts).
 */
export type Access = 'admin' | 'hr' | 'reviewer';

export function accessOf(role: UserRole | string | undefined): Access | null {
  switch (role) {
    case 'SCHOOL_ADMIN':
    case 'SUPER_ADMIN':
      return 'admin';
    case 'HR':
      return 'hr';
    case 'REPORTING_MANAGER':
    case 'INSTITUTE_HEAD':
    case 'FINAL_DECISION_MAKER':
      return 'reviewer';
    default:
      return null;
  }
}

/** For requireSchoolAccess({ anyOf }) on the hiring work HR shares with the admin. */
export const HIRING_TEAM: UserRole[] = ['SCHOOL_ADMIN', 'HR'];

export const REVIEWER_LEVELS: UserRole[] = ['REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'];

export function isAdmin(role: UserRole | string | undefined): boolean {
  return accessOf(role) === 'admin';
}

export function isHiringTeam(role: UserRole | string | undefined): boolean {
  const a = accessOf(role);
  return a === 'admin' || a === 'hr';
}

export function isReviewer(role: UserRole | string | undefined): boolean {
  return accessOf(role) === 'reviewer';
}

/** The access levels a school's workspace can be previewed as (support mode "view as"). Keep in step with VIEW_AS_ROLES in session.ts. */
export const VIEW_AS_LEVELS: UserRole[] = ['SCHOOL_ADMIN', 'HR', 'REPORTING_MANAGER', 'INSTITUTE_HEAD', 'FINAL_DECISION_MAKER'];

/** School management: the final-decision level. */
export function isManagement(role: UserRole | string | undefined): boolean {
  return role === 'FINAL_DECISION_MAKER';
}

/** Who may add and change things (never delete): the hiring team, and management. */
export function canEdit(role: UserRole | string | undefined): boolean {
  return isHiringTeam(role) || isManagement(role);
}

/**
 * Who may open every report, task and activity page. Management sees all of
 * the school's work, but can only look: nothing that changes or deletes data
 * lets management in (see `managementView` in auth.ts, passed by read routes only).
 */
export function canViewAll(role: UserRole | string | undefined): boolean {
  return isAdmin(role) || isManagement(role) || isPrincipal(role);
}

/** The principal (institute head). Sees what management sees, read-only; keeps their own review work. */
export function isPrincipal(role: UserRole | string | undefined): boolean {
  return role === 'INSTITUTE_HEAD';
}

/**
 * Management or the principal: the levels that see every page of the school.
 * Management may also add and edit (canEdit); the principal may only look.
 */
export function seesEverything(role: UserRole | string | undefined): boolean {
  return isManagement(role) || isPrincipal(role);
}

/**
 * A school admin who is also the school's management (the final decision), so
 * a small school can run with one person. The admin already has every power;
 * this makes them count as management wherever management is asked for: the
 * management review round, the reviewer lists, the Pay Guide decision-maker.
 * Only a school admin can carry it, and only an admin can set it (team route).
 */
export function actsAsManagement(user: { role?: UserRole | string; also_management?: boolean } | null | undefined): boolean {
  return !!user && user.role === 'SCHOOL_ADMIN' && user.also_management === true;
}
