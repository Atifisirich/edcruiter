import { describe, expect, it } from 'vitest';
import { checkAvailableFrom, checkHoldReason, checkRejectReason, monthsFromNow, poolDue, poolReminder } from './decisionReasons';
import type { Candidate } from './types';

const NOW = '2026-11-01T10:00:00.000Z';
const by = { id: 'u1', name: 'Asha' };
const pooled = (over: Partial<NonNullable<Candidate['talent_pool']>> = {}, id = 'c1') =>
  ({ id, school_id: 's1', name: 'Atif', talent_pool: { available_from: '2026-11-01', reason: 'Good', at: NOW, by, ...over } } as Candidate);

describe('decision reasons', () => {
  it('needs a listed reason and a note', () => {
    expect(checkRejectReason('weak_subject', 'x').ok).toBe(false);
    expect(checkRejectReason(undefined, 'enough').ok).toBe(false);
    expect(checkRejectReason('other', '   ').ok).toBe(false);
    expect(checkRejectReason('failed_demo', ' lost the class ')).toMatchObject({ ok: true, text: 'Failed demo — lost the class' });
    expect(checkHoldReason('waiting_vacancy', 'next term')).toMatchObject({ ok: true, key: 'waiting_vacancy' });
    expect(checkHoldReason('failed_demo', 'next term').ok).toBe(false);
  });

  it('checks the available-from date', () => {
    expect(checkAvailableFrom('2026-11-01', NOW).ok).toBe(true);
    expect(checkAvailableFrom('2026-10-31', NOW).ok).toBe(false);
    expect(checkAvailableFrom('soon', NOW).ok).toBe(false);
    expect(monthsFromNow(3, NOW)).toBe('2027-02-01');
  });

  it('reminds once, only when the date has come', () => {
    const list = [pooled({ available_from: '2026-11-01' }, 'a'), pooled({ available_from: '2026-12-01' }, 'b'), pooled({ available_from: '2026-10-01', reminded_at: NOW }, 'c')];
    expect(poolDue(list, NOW).map((c) => c.id)).toEqual(['a']);
    expect(poolReminder(list[0], 'u1', NOW)).toMatchObject({ kind: 'talent_pool_due', user_id: 'u1', school_id: 's1' });
  });
});
