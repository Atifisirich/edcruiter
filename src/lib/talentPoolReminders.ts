import { db } from './db';
import { poolDue, poolReminder } from './decisionReasons';

/**
 * Tells HR (once) when someone kept in the talent pool is available again.
 * The notice goes to the person who put them there. Run from the minute
 * scheduler (api/cron/tick). Returns how many notices were made.
 */
export function runTalentPoolReminders(nowIso: string = new Date().toISOString()): number {
  let n = 0;
  for (const school of db.getSchools()) {
    for (const c of poolDue(db.getCandidatesBySchool(school.id), nowIso)) {
      const to = c.talent_pool?.by.id;
      if (!to) continue;
      db.addNotification(poolReminder(c, to, nowIso));
      db.updateCandidate(school.id, c.id, { talent_pool: { ...c.talent_pool!, reminded_at: nowIso } });
      n++;
    }
  }
  return n;
}
