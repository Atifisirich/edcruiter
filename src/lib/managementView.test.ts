import { describe, expect, it } from 'vitest';
import { roleAllowed } from './auth';
import { canViewAll } from './permissions';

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
    expect(canViewAll('INSTITUTE_HEAD')).toBe(false);
  });
});
