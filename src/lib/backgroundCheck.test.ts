import { describe, expect, it } from 'vitest';
import { applyConsent, applyTick, backgroundGate, BACKGROUND_ITEMS, isComplete, modeOf, requiredMissing } from './backgroundCheck';

const by = { id: 'u1', name: 'Hema' };
const now = '2026-01-10T10:00:00.000Z';

function allRequired() {
  let bc = undefined as Parameters<typeof isComplete>[0];
  for (const i of BACKGROUND_ITEMS.filter((x) => x.required)) {
    const r = applyTick(bc, { key: i.key, done: true }, by, now);
    if (r.ok) bc = r.value;
  }
  return bc;
}

describe('background check', () => {
  it('defaults to off', () => {
    expect(modeOf(undefined)).toBe('off');
    expect(modeOf({ background_check_mode: 'before_offer' })).toBe('before_offer');
  });
  it('records who and when, and refuses unknown items', () => {
    const r = applyTick(undefined, { key: 'identity', done: true, note: 'Aadhaar seen' }, by, now);
    expect(r.ok && r.value.items.find((i) => i.key === 'identity')).toMatchObject({ done: true, note: 'Aadhaar seen', by, at: now });
    expect(applyTick(undefined, { key: 'nope', done: true }, by, now).ok).toBe(false);
  });
  it('police verification is optional', () => {
    const bc = allRequired();
    expect(requiredMissing(bc)).toEqual([]);
    expect(isComplete(bc)).toBe(false); // consent still missing
  });
  it('gates the offer only in before_offer mode, until done and consent given', () => {
    const school = { background_check_mode: 'before_offer' as const };
    expect(backgroundGate(school, {}, 'offer')).toMatch(/not finished/);
    expect(backgroundGate(school, {}, 'joined')).toBeNull();
    expect(backgroundGate({}, {}, 'offer')).toBeNull();
    const c = applyConsent(allRequired(), { consent_at: '2026-01-09', mode: 'verbal' }, now);
    expect(c.ok).toBe(true);
    if (c.ok) {
      expect(c.value.completed_at).toBe(now);
      expect(backgroundGate(school, { background_check: c.value }, 'offer')).toBeNull();
    }
  });
  it('gates joining in before_joining mode', () => {
    expect(backgroundGate({ background_check_mode: 'before_joining' }, {}, 'joined')).toMatch(/marked joined/);
  });
  it('refuses a future consent date', () => {
    expect(applyConsent(undefined, { consent_at: '2030-01-01' }, now).ok).toBe(false);
  });
});
