/**
 * What happens to a teacher's booked interviews when they withdraw or are
 * stopped: each open one is cancelled, the reviewer gets their free time back
 * and is told, and the calendar event is removed. Server only.
 */

import { db } from './db';
import { cancelMeetEvent } from './googleCalendar';

export function cancelOpenInterviews(schoolId: string, candidateId: string, byName: string, why: string): number {
  const candidate = db.getCandidateById(schoolId, candidateId);
  const school = db.getSchoolById(schoolId);
  let cancelled = 0;
  for (const iv of db.getScheduledInterviewsByCandidate(schoolId, candidateId)) {
    if (iv.status !== 'scheduled') continue;
    db.updateScheduledInterview(iv.id, { status: 'cancelled' });
    cancelled++;
    const slot = db.getAvailabilitySlots(schoolId, { userId: iv.assigned_user_id }).find((s) => s.interview_id === iv.id);
    if (slot) db.updateAvailabilitySlot(slot.id, { status: 'open', interview_id: undefined });
    if (school?.google_calendar && iv.calendar_event_id) void cancelMeetEvent(school.google_calendar, iv.calendar_event_id).catch(() => undefined);
    db.addNotification({
      id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      school_id: schoolId,
      user_id: iv.assigned_user_id,
      kind: 'interview_cancelled',
      title: 'An interview was cancelled',
      body: `${candidate?.name ?? 'A candidate'}'s interview on ${new Date(iv.scheduled_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} was cancelled by ${byName}: ${why}`,
      href: '/reviewer/home',
      created_at: new Date().toISOString(),
    });
  }
  return cancelled;
}
