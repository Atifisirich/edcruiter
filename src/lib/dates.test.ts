import { describe, expect, it } from 'vitest';
import { compareDates, daysSince, formatDay } from './dates';

describe('formatDay', () => {
  it('shows the day in India time', () => {
    expect(formatDay('2026-11-12T06:00:00.000Z')).toBe('12 Nov 2026');
    // 8 pm UTC is already the next morning in India.
    expect(formatDay('2026-11-12T20:00:00.000Z')).toBe('13 Nov 2026');
    expect(formatDay('2026-09-01T00:00:00.000Z')).toBe('1 Sep 2026');
  });

  it('is empty for a missing or broken date', () => {
    expect(formatDay(undefined)).toBe('');
    expect(formatDay('')).toBe('');
    expect(formatDay('not a date')).toBe('');
  });
});

describe('daysSince', () => {
  const now = new Date('2026-12-03T10:00:00.000Z');
  it('counts whole days', () => {
    expect(daysSince('2026-11-27T10:00:00.000Z', now)).toBe(6);
    expect(daysSince('2026-11-27T11:00:00.000Z', now)).toBe(5);
    expect(daysSince('2026-12-03T09:00:00.000Z', now)).toBe(0);
  });
  it('is never negative, and null with no date', () => {
    expect(daysSince('2026-12-05T00:00:00.000Z', now)).toBe(0);
    expect(daysSince(undefined, now)).toBeNull();
    expect(daysSince('2026-11-27T10:00:00.000Z', '2026-12-03T10:00:00.000Z')).toBe(6);
  });
});

describe('compareDates', () => {
  it('sorts oldest or newest first, missing dates last', () => {
    const list = ['2026-11-02', undefined, '2026-10-01', '2026-12-01'];
    expect([...list].sort((a, b) => compareDates(a, b))).toEqual(['2026-10-01', '2026-11-02', '2026-12-01', undefined]);
    expect([...list].sort((a, b) => compareDates(a, b, true))).toEqual(['2026-12-01', '2026-11-02', '2026-10-01', undefined]);
  });
});
