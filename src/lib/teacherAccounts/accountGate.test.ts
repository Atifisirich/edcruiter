import { describe, expect, it } from 'vitest';
import { needsAccount } from './accountGate';

describe('needsAccount', () => {
  it('asks a new person with no account link and nothing started', () => {
    expect(needsAccount({}, false, 0)).toBe(true);
  });
  it('does not ask once the application is in an account', () => {
    expect(needsAccount({}, true, 0)).toBe(false);
  });
  it('never locks out someone who already started a stage', () => {
    expect(needsAccount({}, false, 1)).toBe(false);
    expect(needsAccount({}, false, 5)).toBe(false);
  });
  it('never locks out someone in or past the spoken interview', () => {
    expect(needsAccount({ ai_interview: { status: 'in_progress' } as never }, false, 0)).toBe(false);
    expect(needsAccount({ ai_interview: { status: 'completed' } as never }, false, 0)).toBe(false);
  });
  it('still asks when the interview is only invited', () => {
    expect(needsAccount({ ai_interview: { status: 'invited' } as never }, false, 0)).toBe(true);
  });
  it('does nothing without a candidate', () => {
    expect(needsAccount(null, false, 0)).toBe(false);
  });
});
