/**
 * Interview reminders for fair bookings: the day before and two hours before.
 * By email when email is set up, and on WhatsApp when the owner turned it on
 * for the fair (the template must be approved by Meta first) and the teacher
 * agreed. Runs every ten minutes while the app is up. Server only.
 */
import { db } from '../db';
import { emailIsConfigured, sendEmail } from '../emailClient';
import { getTeacherStore } from '../teacherAccounts/store';
import type { TeacherStore } from '../teacherAccounts/types';
import { sendPlatformTemplate } from '../whatsappClient';
import { escapeHtml } from './invites';
import { indiaDateTime } from './rules';
import { getFairStore } from './store';
import type { Booking, Fair, FairStore } from './types';

const HOUR = 3_600_000;

/** Which reminder is due for a booking now, if any. A booking made late gets only the later one. */
export function dueReminder(b: Pick<Booking, 'starts_at' | 'reminded'>, now: Date): 'day' | 'soon' | null {
  const left = Date.parse(b.starts_at) - now.getTime();
  const sent = b.reminded ?? [];
  if (left <= 0) return null;
  if (left <= 2 * HOUR) return sent.includes('soon') ? null : 'soon';
  if (left <= 24 * HOUR && left > 3 * HOUR) return sent.includes('day') ? null : 'day';
  return null;
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://edcruiter.com').replace(/\/+$/, '');

export async function runFairReminders(store: FairStore, teachers: TeacherStore, now: Date = new Date()): Promise<number> {
  let sent = 0;
  const fairs = (await store.list('fair')).filter((f) => f.status === 'open' || f.status === 'live');
  for (const fair of fairs) {
    const bookings = await store.list('booking', { fair_id: fair.id });
    for (const booking of bookings) {
      const due = dueReminder(booking, now);
      if (!due) continue;
      // Marked first, so a slow send is never repeated by the next run.
      await store.update('booking', booking.id, { reminded: [...(booking.reminded ?? []), due] });
      if (await remind(store, teachers, fair, booking, due)) sent++;
    }
  }
  return sent;
}

async function remind(store: FairStore, teachers: TeacherStore, fair: Fair, booking: Booking, due: 'day' | 'soon'): Promise<boolean> {
  const teacher = await teachers.getTeacherById(booking.teacher_id);
  const reg = await store.get('registration', `reg_${fair.slug}_${booking.teacher_id}`);
  if (!teacher || !reg || reg.blocked) return false;
  const school = db.getSchoolById(booking.school_id)?.name ?? 'The school';
  const when = indiaDateTime(booking.starts_at);
  const link = `${appUrl()}/fairs/${fair.slug}`;
  const first = teacher.name.trim().split(/\s+/)[0] || 'there';
  let ok = false;

  if (teacher.email && emailIsConfigured()) {
    const lead = due === 'soon' ? 'Your interview starts in about two hours.' : 'Your interview is tomorrow.';
    const r = await sendEmail({
      to: teacher.email,
      kind: 'interview',
      fromName: school,
      subject: `Reminder: interview with ${school}, ${when}`,
      text: `Hello ${first},\n\n${lead}\n${school}, ${when} (India time), at ${fair.name}.\n\nJoin from the fair page: ${link}\nIf you cannot come, cancel there so someone else can have the time.\n\nEdcruiter`,
      html: `<p>Hello ${escapeHtml(first)},</p><p>${lead}<br><strong>${escapeHtml(school)}</strong>, ${escapeHtml(when)} (India time), at ${escapeHtml(fair.name)}.</p><p><a href="${link}">Open the fair page to join</a></p><p>If you cannot come, cancel there so someone else can have the time.<br>Edcruiter</p>`,
    }).catch(() => null);
    ok = !!r?.ok;
  }

  if (fair.whatsapp_reminders && reg.whatsapp_ok && teacher.phone) {
    const r = await sendPlatformTemplate({ toRaw: teacher.phone, template: 'fair_interview_reminder', bodyParams: [first, school, when], buttonParam: fair.slug }).catch(() => null);
    if (r && !r.ok) console.warn('[fairs] WhatsApp reminder not sent:', r.detail ?? r.reason);
    ok = ok || !!r?.ok;
  }
  return ok;
}

const g = globalThis as unknown as { __fairReminderTimer?: ReturnType<typeof setInterval> };

/** Starts the ten-minute reminder run once. Called on any fair request, so it starts after a restart too. */
export function ensureFairReminders(): void {
  if (g.__fairReminderTimer || process.env.NODE_ENV === 'test' || process.env.CRON_SECRET) return;
  g.__fairReminderTimer = setInterval(() => {
    const store = getFairStore();
    const teachers = getTeacherStore();
    if (store && teachers) void runFairReminders(store, teachers).catch((e) => console.warn('[fairs] reminders failed:', e instanceof Error ? e.message : e));
  }, 10 * 60_000);
  g.__fairReminderTimer.unref?.();
}
