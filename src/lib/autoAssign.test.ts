import { describe, expect, it } from 'vitest';
import { isOpenCandidate, openLoad, pickNext, rotationOf } from './autoAssign';

describe('pickNext', () => {
  it('goes round with equal loads', () => {
    const ids = ['a', 'b'];
    const load: Record<string, number> = {};
    let last = -1;
    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      const p = pickNext(ids, new Set(), last, load)!;
      order.push(p.id);
      last = p.index;
      load[p.id] = (load[p.id] ?? 0) + 1;
    }
    expect(order).toEqual(['a', 'b', 'a', 'b', 'a']);
  });
  it('gives the next one to whoever has the fewest', () => {
    expect(pickNext(['a', 'b', 'c'], new Set(), -1, { a: 5, b: 1, c: 3 })?.id).toBe('b');
  });
  it('skips paused people and returns null when nobody is left', () => {
    expect(pickNext(['a', 'b'], new Set(['a']), -1, {})?.id).toBe('b');
    expect(pickNext(['a'], new Set(['a']), -1, {})).toBeNull();
    expect(pickNext([], new Set(), -1, {})).toBeNull();
  });
});

describe('openLoad and rotationOf', () => {
  it('counts only open candidates with an owner', () => {
    const cands = [
      { id: '1', status: 'in_progress' as const }, { id: '2', status: 'hired' as const }, { id: '3', status: 'in_progress' as const, shortlist_status: 'rejected' as const },
    ];
    const own = ['1', '2', '3'].map((id) => ({ candidate_id: id, owner: { id: 'a', name: 'A', since: '' } }));
    expect(openLoad(cands, own)).toEqual({ a: 1 });
    expect(isOpenCandidate(cands[1])).toBe(false);
  });
  it('leaves out paused people and people who cannot own', () => {
    const r = rotationOf({ enabled: true, user_ids: ['a', 'b', 'c'], paused_ids: ['b'] }, [
      { id: 'a', role: 'HR' }, { id: 'b', role: 'HR' }, { id: 'c', role: 'REPORTING_MANAGER' },
    ]);
    expect([...r.skip].sort()).toEqual(['b', 'c']);
  });
});
