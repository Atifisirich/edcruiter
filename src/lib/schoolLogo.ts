/**
 * The school's logo, shown at the top of every offer letter (on screen, on
 * paper, in the email and on the teacher's offer page) and on the school's
 * public page.
 *
 * The picture is kept in the school's record as a data URL, like the photos
 * on the school page, so it is saved wherever the rest of the school is. What
 * pages and emails use is a short link, /api/schools/<id>/logo?v=<time>, which
 * serves the picture to anyone (a logo is public) and changes when a new logo
 * is uploaded. Only PNG, JPEG and WebP whose bytes really are that kind of
 * picture are kept, so nothing that could run as a page is ever served.
 *
 * Pure, so the rules are tested without a server.
 */

export const MAX_LOGO_BYTES = 200 * 1024;

const KINDS: { mime: string; test: (b: Uint8Array) => boolean }[] = [
  { mime: 'image/png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', test: (b) => String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP' },
];

/** The picture inside a data URL, when it is a logo we keep. */
export function decodeLogo(dataUrl: string | undefined | null): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl ?? '');
  if (!m) return null;
  const bytes = Uint8Array.from(Buffer.from(m[2], 'base64'));
  const kind = KINDS.find((k) => k.mime === m[1]);
  if (!kind || bytes.length < 12 || !kind.test(bytes)) return null;
  return { mime: m[1], bytes };
}

/** Checks an uploaded logo. Returns it as kept, or a plain reason. */
export function parseLogo(input: unknown): { ok: true; dataUrl: string } | { ok: false; error: string } {
  if (typeof input !== 'string' || !input.startsWith('data:image/')) return { ok: false, error: 'Choose a picture of your logo: PNG, JPG or WebP.' };
  if (input.length > Math.ceil(MAX_LOGO_BYTES * 1.4) + 40) return { ok: false, error: 'This logo is too big. Use a smaller picture (under 200 KB).' };
  const logo = decodeLogo(input);
  if (!logo) return { ok: false, error: 'This picture could not be read. Use a PNG, JPG or WebP file.' };
  if (logo.bytes.length > MAX_LOGO_BYTES) return { ok: false, error: 'This logo is too big. Use a smaller picture (under 200 KB).' };
  return { ok: true, dataUrl: input };
}

/** The link pages and emails use for the logo. The time makes a new logo show at once. */
export function logoPath(schoolId: string, nowIso = new Date().toISOString()): string {
  return `/api/schools/${encodeURIComponent(schoolId)}/logo?v=${Date.parse(nowIso).toString(36)}`;
}

/** A logo link as a full https address an email can load, or empty when there is none to use. */
export function absoluteLogoUrl(logoUrl: string | undefined, origin: string): string {
  if (!logoUrl) return '';
  if (/^https:\/\//.test(logoUrl)) return logoUrl;
  if (logoUrl.startsWith('/')) return `${origin.replace(/\/$/, '')}${logoUrl}`;
  return '';
}
