/** Platform counts of teacher accounts, for the super admin. Server only. */
import type { TeacherStore } from './types';

export interface TeacherAccountStats {
  total: number;
  last_7_days: number;
  last_30_days: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** Counts accounts by when they were created. A bad date counts in the total only. */
export function countAccounts(createdAt: string[], now: Date = new Date()): TeacherAccountStats {
  const t = now.getTime();
  const within = (days: number) => createdAt.filter((d) => {
    const at = Date.parse(d);
    return Number.isFinite(at) && at <= t && t - at < days * DAY;
  }).length;
  return { total: createdAt.length, last_7_days: within(7), last_30_days: within(30) };
}

/** Null when the store cannot list accounts. */
export async function teacherAccountStats(store: TeacherStore, now: Date = new Date()): Promise<TeacherAccountStats | null> {
  if (!store.teacherCreatedDates) return null;
  return countAccounts(await store.teacherCreatedDates(), now);
}
