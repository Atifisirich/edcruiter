import { describe, expect, it } from 'vitest';
import { roleAllowed } from './auth';
import { canEdit, canViewAll, isPrincipal, seesEverything } from './permissions';

describe('management sees everything but changes nothing', () => {
  it('may open a read route marked managementView, even an admin-only one', () => {
    expect(roleAllowed('FINAL_DECISION_MAKER', { minRole: 'SCHOOL_ADMIN', managementView: true })).toBe(true);
    expect(roleAllowed('FINAL_DECISION_MAKER', { anyOf: ['SCHOOL_ADMIN'], managementView: true })).toBe(true);
  });

  it('is refused by routes that do not set managementView (deletes, billing, team)', () => {
    expect(roleAllowed('FINAL_DECISION_MAKER', { minRole: 'SCHOOL_ADMIN' })).toBe(false);
    expect(roleAllowed('FINAL_DECISION_MAKER', { anyOf: ['SCHOOL_ADMIN', 'HR'] })).toBe(false);
  });

  it('does not widen anyone else', () => {
    expect(roleAllowed('REPORTING_MANAGER', { minRole: 'SCHOOL_ADMIN', managementView: true })).toBe(false);
    expect(roleAllowed('INSTITUTE_HEAD', { anyOf: ['HR'], managementView: true })).toBe(false);
  });

  it('can open the report pages: admin and management only', () => {
    expect(canViewAll('FINAL_DECISION_MAKER')).toBe(true);
    expect(canViewAll('SCHOOL_ADMIN')).toBe(true);
    expect(canViewAll('HR')).toBe(false);
    expect(canViewAll('INSTITUTE_HEAD')).toBe(true);
  });
});

describe('the principal sees what management sees, but only looks', () => {
  it('may read a managementView route and never write to it', () => {
    expect(roleAllowed('INSTITUTE_HEAD', { minRole: 'SCHOOL_ADMIN', managementView: true }, 'GET')).toBe(true);
    expect(roleAllowed('INSTITUTE_HEAD', { anyOf: ['SCHOOL_ADMIN', 'HR'], managementView: true }, 'HEAD')).toBe(true);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', undefined]) {
      expect(roleAllowed('INSTITUTE_HEAD', { anyOf: ['SCHOOL_ADMIN', 'HR'], managementView: true }, method)).toBe(false);
    }
  });

  it('is refused by routes that are not marked managementView', () => {
    expect(roleAllowed('INSTITUTE_HEAD', { anyOf: ['SCHOOL_ADMIN', 'HR'] }, 'GET')).toBe(false);
  });

  it('cannot edit, unlike management, and other reviewers gain nothing', () => {
    expect(canEdit('INSTITUTE_HEAD')).toBe(false);
    expect(canEdit('FINAL_DECISION_MAKER')).toBe(true);
    expect(isPrincipal('INSTITUTE_HEAD')).toBe(true);
    expect(seesEverything('INSTITUTE_HEAD')).toBe(true);
    expect(seesEverything('FINAL_DECISION_MAKER')).toBe(true);
    expect(seesEverything('REPORTING_MANAGER')).toBe(false);
    expect(roleAllowed('REPORTING_MANAGER', { minRole: 'SCHOOL_ADMIN', managementView: true }, 'GET')).toBe(false);
  });
});
