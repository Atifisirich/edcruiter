import { describe, expect, it } from 'vitest';
import { pendingCount, track, whenIdle } from './background';

describe('background work', () => {
  it('waits for tracked work, including work started while waiting', async () => {
    const order: string[] = [];
    track(new Promise<void>((r) => setTimeout(() => {
      order.push('first');
      track(new Promise<void>((r2) => setTimeout(() => { order.push('second'); r2(); }, 10)));
      r();
    }, 10)));
    expect(await whenIdle(1_000)).toBe(true);
    expect(order).toEqual(['first', 'second']);
    expect(pendingCount()).toBe(0);
  });

  it('gives up after the time limit and forgets failed work', async () => {
    track(new Promise((r) => setTimeout(r, 200)));
    expect(await whenIdle(20)).toBe(false);
    await track(Promise.reject(new Error('x'))).catch(() => undefined);
    expect(await whenIdle(1_000)).toBe(true);
  });
});
