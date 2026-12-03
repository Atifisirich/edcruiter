/**
 * Notifications for teachers: someone asked to connect, endorsed them, wrote a
 * recommendation, commented on their post, a school invited them. Server only.
 * Unread messages are counted from the threads, not stored here.
 */
import { randomBytes } from 'crypto';
import type { NetworkStore, NotificationType } from './types';

const KEEP = 100;

/** Never fails the action that caused it. */
export async function notify(net: NetworkStore, teacherId: string, type: NotificationType, text: string, link: string, now = new Date()): Promise<void> {
  if (!teacherId) return;
  try {
    await net.insert({
      kind: 'notification', id: `ntf_${Date.now().toString(36)}${randomBytes(4).toString('hex')}`, teacher_id: teacherId,
      type, text: text.slice(0, 200), link, read: false, created_at: now.toISOString(),
    });
  } catch (e) {
    console.warn('[network] notify:', e instanceof Error ? e.message : e);
  }
}

export async function myNotifications(net: NetworkStore, teacherId: string) {
  const all = await net.list('notification', { teacher_id: teacherId }, KEEP + 50);
  // Old ones are cleared so the list stays short.
  for (const old of all.slice(KEEP)) await net.remove(old.id).catch(() => undefined);
  return all.slice(0, KEEP).map((n) => ({ id: n.id, type: n.type, text: n.text, link: n.link, read: n.read, created_at: n.created_at }));
}

export async function unreadNotifications(net: NetworkStore, teacherId: string): Promise<number> {
  return (await net.list('notification', { teacher_id: teacherId }, KEEP)).filter((n) => !n.read).length;
}

export async function markAllRead(net: NetworkStore, teacherId: string): Promise<void> {
  for (const n of await net.list('notification', { teacher_id: teacherId }, KEEP)) {
    if (!n.read) await net.update('notification', n.id, { read: true });
  }
}
