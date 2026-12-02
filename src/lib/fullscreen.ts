/**
 * Full screen, without ever breaking a button. Many phones (every iPhone, for
 * one) have no full-screen feature for web pages: calling it there throws, and
 * a button that called it first did nothing at all. This asks for full screen
 * where the device can and quietly does nothing where it cannot.
 */

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};
type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null };

/** Whether the page is in full screen now. False on a device that has none. */
export function inFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return !!(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/** Asks for full screen if this device has it. Never throws. */
export function enterFullscreen(): void {
  if (typeof document === 'undefined' || inFullscreen()) return;
  try {
    const el = document.documentElement as FullscreenElement;
    const ask = el.requestFullscreen ?? el.webkitRequestFullscreen ?? el.msRequestFullscreen;
    if (!ask) return;
    const result = ask.call(el);
    if (result && typeof (result as Promise<void>).catch === 'function') (result as Promise<void>).catch(() => undefined);
  } catch {
    // The browser said no: the test carries on without it.
  }
}
