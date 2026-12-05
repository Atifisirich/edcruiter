import { after as nextAfter } from 'next/server';

/**
 * Work the app still has to finish after it has answered a request: saving
 * the store, scoring, sending messages.
 *
 * On Cloud Run with request-based billing the server gets CPU only while a
 * request is open, so this work slows to a crawl once the answer has gone.
 * The once-a-minute scheduler call (/api/cron/tick) waits here until it is
 * done, which gives it the CPU it needs.
 */
const g = globalThis as unknown as { __backgroundWork?: Set<Promise<unknown>> };
const pending = (g.__backgroundWork ??= new Set());

/** Remembers `p` until it settles. Returns it unchanged. */
export function track<T>(p: Promise<T>): Promise<T> {
  pending.add(p);
  const done = () => { pending.delete(p); };
  p.then(done, done);
  return p;
}

/** How many pieces of work are still running. */
export function pendingCount(): number {
  return pending.size;
}

/**
 * Resolves once nothing is left running (work started meanwhile included),
 * or after `maxMs`, whichever comes first. True when everything finished.
 */
export async function whenIdle(maxMs: number): Promise<boolean> {
  const deadline = Date.now() + maxMs;
  while (pending.size) {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    await Promise.race([
      Promise.allSettled([...pending]),
      new Promise((r) => setTimeout(r, left)),
    ]);
  }
  return true;
}

/** Next's `after`, with the work tracked so the scheduler call can wait for it. */
export function after(task: () => unknown): void {
  nextAfter(() => track(Promise.resolve().then(task)));
}
