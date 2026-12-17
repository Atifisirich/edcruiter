/**
 * The 5-minute interview reminder: who is reminded and when. Pure logic, used
 * by the server sweep and by the pop-up. Staff only: the candidate area has no
 * notification surface, and the candidate already gets the link by WhatsApp and email.
 */

import type { ScheduledInterview } from './types';

export const REMIND_MINUTES = 5;

/** The people who get the reminder: whoever takes the interview and whoever booked it. Each once. */
export function peopleToRemind(i: Pick<ScheduledInterview, 'assigned_user_id' | 'scheduled_by_id'>): string[] {
  return [...new Set([i.assigned_user_id, i.scheduled_by_id].filter(Boolean))];
}

/** Minutes until the interview starts (negative once it has started). */
export function minutesUntil(startIso: string, now: Date): number {
  return (new Date(startIso).getTime() - now.getTime()) / 60_000;
}

/** True from 5 minutes before the start until the start. */
export function inReminderWindow(startIso: string, now: Date, minutes = REMIND_MINUTES): boolean {
  const m = minutesUntil(startIso, now);
  return Number.isFinite(m) && m <= minutes && m > 0;
}

/** Interviews that need their reminder created now: still booked, not reminded yet, inside the window. */
export function dueForReminder(all: ScheduledInterview[], now: Date): ScheduledInterview[] {
  return all.filter((i) => i.status === 'scheduled' && !i.reminded_at && inReminderWindow(i.scheduled_at, now));
}

/** A person's own booked interviews starting within `minutes`, soonest first. */
export function upcomingFor(all: ScheduledInterview[], userId: string, now: Date, minutes = 10): ScheduledInterview[] {
  return all
    .filter((i) => i.status === 'scheduled' && peopleToRemind(i).includes(userId) && minutesUntil(i.scheduled_at, now) > 0 && minutesUntil(i.scheduled_at, now) <= minutes)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
}
