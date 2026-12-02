/** The fair rules that need no storage: dates, cleaning what people type, interview times. Safe in the browser. */
import type { Booth, Fair, FairPackage, FairStatus, InterviewWindow, Vacancy } from './types';

export const FAIR_STATUSES: { value: FairStatus; label: string; hint: string }[] = [
  { value: 'draft', label: 'Draft', hint: 'Only you can see it.' },
  { value: 'selling', label: 'Selling booths', hint: 'Schools can buy. Teachers cannot see it yet.' },
  { value: 'open', label: 'Open to teachers', hint: 'Public page, registration and applications.' },
  { value: 'live', label: 'Live', hint: 'The fair is on now.' },
  { value: 'closed', label: 'Closed', hint: 'Nothing new can be bought or applied for.' },
];

export const DEFAULT_PACKAGES: FairPackage[] = [
  { id: 'starter', name: 'Starter booth', price_inr: 4999, max_vacancies: 5, rooms: 1, featured: false, includes: 'School page and applications' },
  { id: 'hiring', name: 'Hiring booth', price_inr: 11999, max_vacancies: 15, rooms: 3, featured: false, includes: 'More vacancies and 3 interview rooms' },
  { id: 'featured', name: 'Featured booth', price_inr: 24999, max_vacancies: 50, rooms: 8, featured: true, includes: 'Top of the list and 8 interview rooms' },
];

export const FAIR_CONSENT_VERSION = '2026-12-01';

export const text = (v: unknown, max = 200): string =>
  typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '';

const whole = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(v));
  return v === '' || v === null || v === undefined || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Only https links are ever shown to anyone. */
export function httpsUrl(v: unknown): string {
  const s = text(v, 500);
  if (!s) return '';
  try {
    return new URL(s).protocol === 'https:' ? s : '';
  } catch {
    return '';
  }
}

export const slugOf = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// ---------------------------------------------------------------- dates

/** Today in India, YYYY-MM-DD. */
export const indiaDay = (now: Date): string => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const isPublic = (fair: Fair): boolean => fair.status === 'open' || fair.status === 'live' || fair.status === 'closed';

/** Teachers may register, apply and book. */
export const takingApplications = (fair: Fair, now: Date): boolean =>
  (fair.status === 'open' || fair.status === 'live') && indiaDay(now) <= addDays(fair.ends_on, fair.apply_days_after);

export const sellingBooths = (fair: Fair, now: Date): boolean =>
  (fair.status === 'selling' || fair.status === 'open' || fair.status === 'live') && indiaDay(now) <= fair.ends_on;

/** After this window a school still sees who applied, but not how to reach them. */
export const contactsVisible = (fair: Fair, now: Date): boolean =>
  indiaDay(now) <= addDays(fair.ends_on, fair.school_access_days_after);

// ---------------------------------------------------------------- cleaning

export type Cleaned<T> = { ok: true; value: T } | { ok: false; error: string };

export type FairInput = Omit<Fair, 'kind' | 'id' | 'fair_id' | 'slug' | 'created_at'>;

function cleanPackages(v: unknown): FairPackage[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: FairPackage[] = [];
  for (const raw of v.slice(0, 8)) {
    const p = (raw ?? {}) as Record<string, unknown>;
    const name = text(p.name, 60);
    if (!name) continue;
    let id = text(p.id, 40).replace(/[^a-z0-9-]/g, '') || slugOf(name) || 'package';
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    out.push({
      id,
      name,
      price_inr: whole(p.price_inr, 0, 10_00_000, 0),
      max_vacancies: whole(p.max_vacancies, 1, 100, 5),
      rooms: whole(p.rooms, 1, 20, 1),
      featured: p.featured === true,
      includes: text(p.includes, 200),
    });
  }
  return out;
}

export function cleanFair(raw: Record<string, unknown>): Cleaned<FairInput> {
  const name = text(raw.name, 120);
  const starts_on = text(raw.starts_on, 10);
  const ends_on = text(raw.ends_on, 10) || starts_on;
  const day_start = text(raw.day_start, 5) || '10:00';
  const day_end = text(raw.day_end, 5) || '17:00';
  const status = FAIR_STATUSES.find((s) => s.value === raw.status)?.value ?? 'draft';
  const packages = cleanPackages(raw.packages);
  if (!slugOf(name)) return { ok: false, error: 'Give the fair a name.' };
  if (!isDate(starts_on) || !isDate(ends_on)) return { ok: false, error: 'Choose the fair dates.' };
  if (ends_on < starts_on) return { ok: false, error: 'The last day is before the first day.' };
  if (ends_on > addDays(starts_on, 13)) return { ok: false, error: 'A fair can run for at most 14 days.' };
  if (!isTime(day_start) || !isTime(day_end) || day_end <= day_start) return { ok: false, error: 'Check the opening and closing times.' };
  if (status !== 'draft' && packages.length === 0) return { ok: false, error: 'Add at least one booth package first.' };
  return {
    ok: true,
    value: {
      name,
      city: text(raw.city, 80),
      about: text(raw.about, 1500),
      starts_on,
      ends_on,
      day_start,
      day_end,
      status,
      packages,
      pass_price_inr: whole(raw.pass_price_inr, 0, 10_000, 0),
      pass_includes: text(raw.pass_includes, 500),
      apply_days_after: whole(raw.apply_days_after, 0, 60, 7),
      school_access_days_after: whole(raw.school_access_days_after, 0, 180, 30),
      ad_spend_inr: whole(raw.ad_spend_inr, 0, 1_00_00_000, 0),
      other_costs_inr: whole(raw.other_costs_inr, 0, 1_00_00_000, 0),
    },
  };
}

export type BoothContent = Pick<Booth, 'headline' | 'about' | 'benefits' | 'location' | 'video_url' | 'room_links' | 'vacancies' | 'windows'>;

export function cleanBooth(raw: Record<string, unknown>, fair: Fair, pack: FairPackage): Cleaned<BoothContent> {
  const vacancies: Vacancy[] = [];
  const ids = new Set<string>();
  for (const item of Array.isArray(raw.vacancies) ? raw.vacancies : []) {
    const v = (item ?? {}) as Record<string, unknown>;
    const title = text(v.title, 100);
    if (!title) continue;
    const salary_min = whole(v.salary_min, 0, 10_00_000, 0) || null;
    const salary_max = whole(v.salary_max, 0, 10_00_000, 0) || null;
    if (salary_min && salary_max && salary_max < salary_min) return { ok: false, error: `${title}: the higher salary is below the lower one.` };
    let id = text(v.id, 40).replace(/[^a-z0-9]/g, '');
    for (let n = vacancies.length + 1; !id || ids.has(id); n++) id = `v${Date.now().toString(36)}${n}`;
    ids.add(id);
    vacancies.push({ id, title, subject: text(v.subject, 60), grades: text(v.grades, 60), salary_min, salary_max, openings: whole(v.openings, 1, 100, 1) });
  }
  if (vacancies.length > pack.max_vacancies) return { ok: false, error: `Your package allows ${pack.max_vacancies} vacancies.` };

  const links = (Array.isArray(raw.room_links) ? raw.room_links : []).map((l) => text(l, 500)).filter(Boolean);
  if (links.some((l) => !httpsUrl(l))) return { ok: false, error: 'Meeting links must start with https://' };
  if (links.length > pack.rooms) return { ok: false, error: `Your package allows ${pack.rooms} interview rooms.` };

  const video = text(raw.video_url, 500);
  if (video && !httpsUrl(video)) return { ok: false, error: 'The video link must start with https://' };

  const windows: InterviewWindow[] = [];
  for (const item of Array.isArray(raw.windows) ? raw.windows.slice(0, 20) : []) {
    const w = (item ?? {}) as Record<string, unknown>;
    const window = { date: text(w.date, 10), from: text(w.from, 5), to: text(w.to, 5), minutes: whole(w.minutes, 10, 60, 15) };
    if (!window.date && !window.from && !window.to) continue;
    if (!isDate(window.date) || window.date < fair.starts_on || window.date > fair.ends_on) return { ok: false, error: 'Interview times must be on a day of the fair.' };
    if (!isTime(window.from) || !isTime(window.to) || window.to <= window.from) return { ok: false, error: 'Check the interview times.' };
    if (window.from < fair.day_start || window.to > fair.day_end) return { ok: false, error: `Interview times must be between ${fair.day_start} and ${fair.day_end}.` };
    windows.push(window);
  }

  return {
    ok: true,
    value: {
      headline: text(raw.headline, 140),
      about: text(raw.about, 2000),
      benefits: text(raw.benefits, 1000),
      location: text(raw.location, 120),
      video_url: video,
      room_links: links,
      vacancies,
      windows,
    },
  };
}

// ---------------------------------------------------------------- interview times

/** Every interview start time a booth offers, as ISO strings, in order. */
export function slotTimes(windows: InterviewWindow[]): { starts_at: string; minutes: number }[] {
  const out = new Map<string, number>();
  for (const w of windows) {
    const end = Date.parse(`${w.date}T${w.to}:00+05:30`);
    for (let t = Date.parse(`${w.date}T${w.from}:00+05:30`); t + w.minutes * 60_000 <= end; t += w.minutes * 60_000) {
      const iso = new Date(t).toISOString();
      if (!out.has(iso)) out.set(iso, w.minutes);
    }
  }
  return [...out].map(([starts_at, minutes]) => ({ starts_at, minutes })).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export const overlaps = (a: { starts_at: string; minutes: number }, b: { starts_at: string; minutes: number }): boolean =>
  Date.parse(a.starts_at) < Date.parse(b.starts_at) + b.minutes * 60_000 &&
  Date.parse(b.starts_at) < Date.parse(a.starts_at) + a.minutes * 60_000;

// ---------------------------------------------------------------- display

export const indiaDate = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const indiaDateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export const fairDates = (f: Pick<Fair, 'starts_on' | 'ends_on'>): string =>
  f.starts_on === f.ends_on ? indiaDate(f.starts_on) : `${indiaDate(f.starts_on)} to ${indiaDate(f.ends_on)}`;
