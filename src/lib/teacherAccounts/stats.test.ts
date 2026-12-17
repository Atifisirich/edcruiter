import { describe, expect, it } from 'vitest';
import { countAccounts } from './stats';

describe('countAccounts', () => {
  const now = new Date('2026-06-30T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

  it('counts the total, the last 7 days and the last 30 days', () => {
    expect(countAccounts([ago(1), ago(6), ago(8), ago(29), ago(31), ago(200)], now)).toEqual({ total: 6, last_7_days: 2, last_30_days: 4 });
  });

  it('is zero for no accounts and ignores unreadable dates in the windows', () => {
    expect(countAccounts([], now)).toEqual({ total: 0, last_7_days: 0, last_30_days: 0 });
    expect(countAccounts(['nonsense'], now)).toEqual({ total: 1, last_7_days: 0, last_30_days: 0 });
  });
});
