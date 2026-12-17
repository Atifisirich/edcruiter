/**
 * Web Push groundwork (no sending yet).
 *
 * Sending needs the `web-push` npm package and VAPID keys (new secrets), so it
 * is intentionally not wired up. Plan:
 *  1. `npm i web-push`; generate keys once with `npx web-push generate-vapid-keys`.
 *  2. Env: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:).
 *  3. Table `push_subscriptions(user_id, endpoint, p256dh, auth)` + API route to save one.
 *  4. Call webpush.sendNotification(sub, JSON.stringify({ title, body, url })) from
 *     the existing notification creation path. public/sw.js already shows these.
 */

export type PushPayload = { title: string; body?: string; url?: string };

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Browser-side: ask permission and return a subscription JSON, or null. */
export async function subscribeToPush(publicKey: string): Promise<PushSubscriptionJSON | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  if ((await Notification.requestPermission()) !== "granted") return null;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  });
  return sub.toJSON();
}
