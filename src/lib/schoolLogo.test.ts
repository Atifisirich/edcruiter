import { describe, expect, it } from 'vitest';
import { absoluteLogoUrl, decodeLogo, logoPath, parseLogo } from './schoolLogo';

const png = (extra = 0) => `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...new Array(extra).fill(1)]).toString('base64')}`;

describe('the school logo', () => {
  it('keeps a real PNG, JPEG or WebP', () => {
    expect(parseLogo(png()).ok).toBe(true);
    expect(decodeLogo(png())?.mime).toBe('image/png');
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64')}`;
    expect(parseLogo(jpeg).ok).toBe(true);
    const webp = `data:image/webp;base64,${Buffer.from('RIFF\0\0\0\0WEBPVP8 ').toString('base64')}`;
    expect(parseLogo(webp).ok).toBe(true);
  });
  it('refuses anything that is not that picture, or too big', () => {
    expect(parseLogo('https://example.com/logo.png').ok).toBe(false);
    expect(parseLogo(`data:image/svg+xml;base64,${Buffer.from('<svg onload="x()"/>').toString('base64')}`).ok).toBe(false);
    // Says PNG, but is a page.
    expect(parseLogo(`data:image/png;base64,${Buffer.from('<html><script>x()</script></html>').toString('base64')}`).ok).toBe(false);
    expect(parseLogo(png(210 * 1024)).ok).toBe(false);
    expect(parseLogo(42).ok).toBe(false);
  });
  it('is linked by a short address that changes with each upload', () => {
    expect(logoPath('school_1', '2026-12-04T00:00:00.000Z')).toMatch(/^\/api\/schools\/school_1\/logo\?v=[a-z0-9]+$/);
    expect(logoPath('s', '2026-12-04T00:00:00.000Z')).not.toBe(logoPath('s', '2026-12-05T00:00:00.000Z'));
  });
  it('becomes a full address for an email', () => {
    expect(absoluteLogoUrl('/api/schools/s/logo?v=1', 'https://edcruiter.com/')).toBe('https://edcruiter.com/api/schools/s/logo?v=1');
    expect(absoluteLogoUrl('https://cdn.x/logo.png', 'https://edcruiter.com')).toBe('https://cdn.x/logo.png');
    expect(absoluteLogoUrl('data:image/png;base64,AAAA', 'https://edcruiter.com')).toBe('');
    expect(absoluteLogoUrl(undefined, 'https://edcruiter.com')).toBe('');
  });
});
