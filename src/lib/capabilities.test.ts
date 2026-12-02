import { describe, expect, it } from 'vitest';
import { CAPABILITIES, isCapabilityId, managementHas } from './capabilities';
import { denialReason } from './auth';
import { stripProtectedSchoolFields } from './schoolStatus';

describe('what management can be allowed to do', () => {
  it('knows its permissions and nothing else', () => {
    expect(isCapabilityId('settings')).toBe(true);
    expect(isCapabilityId('delete')).toBe(true);
    expect(isCapabilityId('make-me-owner')).toBe(false);
    expect(CAPABILITIES.map((c) => c.id)).toEqual(['settings', 'team', 'billing', 'integrations', 'delete']);
  });

  it('is only what the school admin granted, school by school', () => {
    expect(managementHas({ management_grants: ['settings'] }, 'settings')).toBe(true);
    expect(managementHas({ management_grants: ['settings'] }, 'team')).toBe(false);
    expect(managementHas({}, 'settings')).toBe(false);
    expect(managementHas(undefined, 'settings')).toBe(false);
  });

  it('cannot be set through the school settings route', () => {
    expect(stripProtectedSchoolFields({ name: 'x', management_grants: ['team'] }, false)).toEqual({ name: 'x' });
  });

  it('tells management to ask when the admin can allow it', () => {
    expect(denialReason('FINAL_DECISION_MAKER', 'settings')).toMatch(/permission/);
    expect(denialReason('FINAL_DECISION_MAKER')).toMatch(/school admin/);
  });
});
