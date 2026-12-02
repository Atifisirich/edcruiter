import { afterEach, describe, expect, it, vi } from 'vitest';
import { enterFullscreen, inFullscreen } from './fullscreen';

const setDocument = (doc: unknown) => vi.stubGlobal('document', doc);
afterEach(() => vi.unstubAllGlobals());

describe('full screen on a phone that has none', () => {
  it('does nothing, and does not throw, when the device has no full-screen feature', () => {
    setDocument({ documentElement: {} });
    expect(() => enterFullscreen()).not.toThrow();
    expect(inFullscreen()).toBe(false);
  });

  it('uses the older Safari name when that is all there is', () => {
    const webkit = vi.fn();
    setDocument({ documentElement: { webkitRequestFullscreen: webkit } });
    enterFullscreen();
    expect(webkit).toHaveBeenCalledOnce();
  });

  it('asks the standard way, and swallows a refusal', async () => {
    const refuse = vi.fn(() => Promise.reject(new Error('not allowed')));
    setDocument({ documentElement: { requestFullscreen: refuse } });
    expect(() => enterFullscreen()).not.toThrow();
    await Promise.resolve();
    expect(refuse).toHaveBeenCalledOnce();
  });

  it('swallows a browser that throws at once', () => {
    setDocument({ documentElement: { requestFullscreen: () => { throw new Error('denied'); } } });
    expect(() => enterFullscreen()).not.toThrow();
  });

  it('does not ask again when already in full screen', () => {
    const ask = vi.fn();
    setDocument({ fullscreenElement: {}, documentElement: { requestFullscreen: ask } });
    enterFullscreen();
    expect(ask).not.toHaveBeenCalled();
    expect(inFullscreen()).toBe(true);
  });
});
