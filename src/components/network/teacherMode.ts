'use client';

/**
 * Whether this browser has a signed-in teacher, so the whole site shows the
 * teacher's own top bar instead of the school-facing one. The real sign-in is
 * the httpOnly cookie; this is only a hint the page can read. The teacher bar
 * sets it when the account answers, and clears it on sign-out or a 401.
 */
import { useSyncExternalStore } from 'react';

const NAME = 'edcruiter_teacher_in';
const EVENT = 'edcruiter-teacher-mode';

export function setTeacherMode(on: boolean): void {
  if (typeof document === 'undefined') return;
  const has = document.cookie.split('; ').includes(`${NAME}=1`);
  if (has === on) return;
  document.cookie = on ? `${NAME}=1; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax` : `${NAME}=; path=/; max-age=0; samesite=lax`;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function useTeacherMode(): boolean {
  return useSyncExternalStore(subscribe, () => document.cookie.split('; ').includes(`${NAME}=1`), () => false);
}

/** Pages that belong to the teacher network: they always show the teacher bar. */
export function isTeacherPath(path: string | null): boolean {
  if (!path) return false;
  return path === '/network' || path.startsWith('/network/') || path === '/people' || path === '/messages'
    || path === '/notifications' || path === '/teacher/account';
}

/** Sign the teacher out of this browser and leave for the main site. */
export async function teacherSignOut(): Promise<void> {
  await fetch('/api/teacher-account/logout', { method: 'POST' }).catch(() => undefined);
  setTeacherMode(false);
  window.location.href = '/teachers';
}
