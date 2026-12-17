/**
 * Check-in at the venue. Every registered teacher has a short code, shown on
 * their pass as a QR code. Fair staff (or a school's desk) scan it or type it.
 * A teacher is never told who else is checked in. Server only.
 */
import { randomBytes } from 'crypto';
import { ApiError } from '../teacherAccounts/service';
import type { TeacherStore } from '../teacherAccounts/types';
import { registrationOf } from './service';
import type { Fair, FairStore, Registration } from './types';

// No 0, O, 1, I or L: the code may be read out or typed from a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newCheckinCode(): string {
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** What a scanned QR or typed code reduces to: upper case letters and digits only. */
export const cleanCode = (raw: unknown): string => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);

/** The teacher's own code, made the first time it is asked for. */
export async function passOf(store: FairStore, fair: Fair, teacherId: string): Promise<{ code: string; checked_in_at: string | null }> {
  const reg = await registrationOf(store, fair, teacherId);
  if (reg.checkin_code) return { code: reg.checkin_code, checked_in_at: reg.checked_in_at ?? null };
  const code = newCheckinCode();
  await store.update('registration', reg.id, { checkin_code: code });
  return { code, checked_in_at: reg.checked_in_at ?? null };
}

async function findByCode(store: FairStore, fair: Fair, codeRaw: unknown): Promise<Registration> {
  const code = cleanCode(codeRaw);
  if (code.length < 6) throw new ApiError(400, 'Enter the code shown under the QR pass.');
  const reg = (await store.list('registration', { fair_id: fair.id })).find((r) => r.checkin_code === code);
  if (!reg) throw new ApiError(404, 'No teacher has this code at this fair.');
  if (reg.blocked) throw new ApiError(403, 'This teacher was removed from the fair.');
  return reg;
}

export interface CheckinResult {
  name: string;
  already: boolean;
  checked_in_at: string;
}

export async function checkIn(store: FairStore, teachers: TeacherStore | null, fair: Fair, codeRaw: unknown, now: Date = new Date()): Promise<CheckinResult> {
  if (fair.status === 'draft' || fair.status === 'closed') throw new ApiError(400, 'This fair is not open for check-in.');
  const reg = await findByCode(store, fair, codeRaw);
  const name = (await teachers?.getTeacherById(reg.teacher_id))?.name ?? 'Teacher';
  if (reg.checked_in_at) return { name, already: true, checked_in_at: reg.checked_in_at };
  const at = now.toISOString();
  await store.update('registration', reg.id, { checked_in_at: at });
  return { name, already: false, checked_in_at: at };
}

/** Takes a check-in back, for a pass scanned by mistake. */
export async function undoCheckIn(store: FairStore, fair: Fair, registrationId: unknown): Promise<void> {
  const reg = typeof registrationId === 'string' ? await store.get('registration', registrationId) : null;
  if (!reg || reg.fair_id !== fair.id) throw new ApiError(404, 'Registration not found.');
  await store.update('registration', reg.id, { checked_in_at: null });
}

/** The check-in desk for fair staff: the counts and who came in last. */
export async function checkinDesk(store: FairStore, teachers: TeacherStore | null, fair: Fair) {
  const regs = (await store.list('registration', { fair_id: fair.id })).filter((r) => !r.blocked);
  const inside = regs.filter((r) => r.checked_in_at).sort((a, b) => (b.checked_in_at ?? '').localeCompare(a.checked_in_at ?? ''));
  const recent = [];
  for (const r of inside.slice(0, 15)) {
    const t = await teachers?.getTeacherById(r.teacher_id);
    recent.push({ registration_id: r.id, name: t?.name ?? 'Teacher', at: r.checked_in_at! });
  }
  return { registered: regs.length, checked_in: inside.length, recent };
}
