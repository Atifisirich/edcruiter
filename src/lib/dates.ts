/**
 * Small date helpers shared by lists, profiles and exports. Dates are shown
 * as the school sees them: India time, "12 Nov 2026".
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "12 Nov 2026" in India time, or "" when the date is missing or unreadable. */
export function formatDay(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return `${get('day')} ${MONTHS[get('month') - 1]} ${get('year')}`;
}

/** Whole days from `iso` to `now` (never negative), or null when the date is missing. */
export function daysSince(iso: string | null | undefined, now: Date | string = new Date()): number | null {
  const d = parse(iso);
  const n = typeof now === 'string' ? parse(now) : now;
  if (!d || !n) return null;
  return Math.max(0, Math.floor((n.getTime() - d.getTime()) / DAY_MS));
}

/** Oldest first, for sorting; missing dates go last either way. */
export function compareDates(a: string | null | undefined, b: string | null | undefined, newestFirst = false): number {
  const ta = parse(a)?.getTime();
  const tb = parse(b)?.getTime();
  if (ta === undefined && tb === undefined) return 0;
  if (ta === undefined) return 1;
  if (tb === undefined) return -1;
  return newestFirst ? tb - ta : ta - tb;
}
