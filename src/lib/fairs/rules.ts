/** The fair rules that need no storage: dates, cleaning what people type, interview times. Safe in the browser. */
import type {
  AddonKind, Booth, ChosenAddon, Coupon, Fair, FairAddon, FairPackage, FairRecord, FairStatus, InterviewWindow, Sponsor, Talk, Vacancy,
} from './types';

export const FAIR_STATUSES: { value: FairStatus; label: string; hint: string }[] = [
  { value: 'draft', label: 'Draft', hint: 'Only you can see it.' },
  { value: 'selling', label: 'Selling booths', hint: 'Schools can buy. Teachers cannot see it yet.' },
  { value: 'open', label: 'Open to teachers', hint: 'Public page, registration and applications.' },
  { value: 'live', label: 'Live', hint: 'The fair is on now.' },
  { value: 'closed', label: 'Closed', hint: 'Nothing new can be bought or applied for.' },
];

export const DEFAULT_PACKAGES: FairPackage[] = [
  { id: 'starter', name: 'Starter booth', price_inr: 4999, max_vacancies: 5, rooms: 1, featured: false, invites: 0, talks: 0, includes: 'School page, every teacher who applies, 1 interview room' },
  { id: 'hiring', name: 'Hiring booth', price_inr: 11999, max_vacancies: 15, rooms: 3, featured: false, invites: 100, talks: 0, includes: 'Search teachers and invite 100 to apply, 3 interview rooms' },
  { id: 'featured', name: 'Featured booth', price_inr: 24999, max_vacancies: 50, rooms: 8, featured: true, invites: 300, talks: 1, includes: 'Top of the list, invite 300 teachers, a live talk, 8 interview rooms' },
];

export const DEFAULT_ADDONS: FairAddon[] = [
  { id: 'room', name: 'Extra interview room', price_inr: 1500, adds: 'room', amount: 1, max_qty: 10 },
  { id: 'featured-vacancy', name: 'Featured vacancy', price_inr: 2000, adds: 'featured_vacancy', amount: 1, max_qty: 10 },
  { id: 'invites', name: '100 more teacher invites', price_inr: 2500, adds: 'invites', amount: 100, max_qty: 5 },
];

export const ADDON_KINDS: { value: AddonKind; label: string }[] = [
  { value: 'room', label: 'Interview rooms' },
  { value: 'vacancies', label: 'Vacancies' },
  { value: 'invites', label: 'Teacher invites' },
  { value: 'featured_vacancy', label: 'Featured vacancies' },
];

/** Raised whenever what teachers agree to changes. */
export const FAIR_CONSENT_VERSION = '2026-12-03';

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
      invites: whole(p.invites, 0, 5000, 0),
      talks: whole(p.talks, 0, 10, 0),
      includes: text(p.includes, 200),
    });
  }
  return out;
}

function cleanAddons(v: unknown): FairAddon[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: FairAddon[] = [];
  for (const raw of v.slice(0, 10)) {
    const a = (raw ?? {}) as Record<string, unknown>;
    const name = text(a.name, 60);
    const adds = ADDON_KINDS.find((k) => k.value === a.adds)?.value;
    if (!name || !adds) continue;
    let id = text(a.id, 40).replace(/[^a-z0-9-]/g, '') || slugOf(name) || 'addon';
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    out.push({ id, name, adds, price_inr: whole(a.price_inr, 0, 10_00_000, 0), amount: whole(a.amount, 1, 1000, 1), max_qty: whole(a.max_qty, 1, 50, 1) });
  }
  return out;
}

const newId = (prefix: string, n: number) => `${prefix}${Date.now().toString(36)}${n}`;

function cleanSponsors(v: unknown): Cleaned<Sponsor[]> {
  const out: Sponsor[] = [];
  for (const raw of Array.isArray(v) ? v.slice(0, 20) : []) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const name = text(s.name, 80);
    if (!name) continue;
    const link = text(s.link, 500);
    const logo = text(s.logo_url, 500);
    if ((link && !httpsUrl(link)) || (logo && !httpsUrl(logo))) return { ok: false, error: `${name}: links must start with https://` };
    out.push({
      id: text(s.id, 40).replace(/[^a-z0-9]/g, '') || newId('sp', out.length), name, tier: text(s.tier, 40),
      link, logo_url: logo, amount_inr: whole(s.amount_inr, 0, 1_00_00_000, 0),
    });
  }
  return { ok: true, value: out };
}

/** Talks must be on a day of the fair, inside its hours, with an https link. */
export function cleanTalks(v: unknown, fair: Pick<Fair, 'starts_on' | 'ends_on' | 'day_start' | 'day_end'>, max: number): Cleaned<Talk[]> {
  const out: Talk[] = [];
  for (const raw of Array.isArray(v) ? v.slice(0, 20) : []) {
    const t = (raw ?? {}) as Record<string, unknown>;
    const title = text(t.title, 120);
    if (!title) continue;
    const date = text(t.date, 10) || text(t.starts_at, 40).slice(0, 10);
    const time = text(t.time, 5);
    let starts_at = text(t.starts_at, 40);
    if (date && time) starts_at = isDate(date) && isTime(time) ? new Date(`${date}T${time}:00+05:30`).toISOString() : '';
    if (!starts_at || Number.isNaN(Date.parse(starts_at))) return { ok: false, error: `${title}: choose the day and time.` };
    const day = indiaDay(new Date(starts_at));
    const at = new Date(Date.parse(starts_at) + 330 * 60_000).toISOString().slice(11, 16);
    if (day < fair.starts_on || day > fair.ends_on || at < fair.day_start || at >= fair.day_end) {
      return { ok: false, error: `${title}: talks must be during the fair, between ${fair.day_start} and ${fair.day_end}.` };
    }
    const link = text(t.link, 500);
    if (!httpsUrl(link)) return { ok: false, error: `${title}: add a meeting or stream link that starts with https://` };
    out.push({ id: text(t.id, 40).replace(/[^a-z0-9]/g, '') || newId('t', out.length), title, starts_at: new Date(starts_at).toISOString(), minutes: whole(t.minutes, 10, 180, 30), link });
  }
  if (out.length > max) return { ok: false, error: max ? `You can hold ${max} talk${max > 1 ? 's' : ''}.` : 'Your package does not include talks.' };
  return { ok: true, value: out.sort((a, b) => a.starts_at.localeCompare(b.starts_at)) };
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
  const early_bird_until = text(raw.early_bird_until, 10);
  if (early_bird_until && !isDate(early_bird_until)) return { ok: false, error: 'Check the early-bird date.' };
  const masterclass = text(raw.pass_masterclass_url, 500);
  if (masterclass && !httpsUrl(masterclass)) return { ok: false, error: 'The masterclass link must start with https://' };
  const sponsors = cleanSponsors(raw.sponsors);
  if (!sponsors.ok) return sponsors;
  const talks = cleanTalks(raw.talks, { starts_on, ends_on, day_start, day_end }, 20);
  if (!talks.ok) return talks;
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
      pass_masterclass_url: masterclass,
      early_bird_until,
      early_bird_percent: early_bird_until ? whole(raw.early_bird_percent, 0, 90, 0) : 0,
      addons: cleanAddons(raw.addons),
      sponsors: sponsors.value,
      talks: talks.value,
      guarantee_min: whole(raw.guarantee_min, 0, 10_000, 0),
      whatsapp_reminders: raw.whatsapp_reminders === true,
      apply_days_after: whole(raw.apply_days_after, 0, 60, 7),
      school_access_days_after: whole(raw.school_access_days_after, 0, 180, 30),
      ad_spend_inr: whole(raw.ad_spend_inr, 0, 1_00_00_000, 0),
      other_costs_inr: whole(raw.other_costs_inr, 0, 1_00_00_000, 0),
    },
  };
}

export type BoothContent = Pick<Booth, 'headline' | 'about' | 'benefits' | 'location' | 'video_url' | 'room_links' | 'vacancies' | 'windows' | 'talks'>;

export interface BoothLimits {
  vacancies: number;
  rooms: number;
  invites: number;
  featured_vacancies: number;
  talks: number;
}

/** What a booth may hold: its package plus the add-ons bought with it. */
export function boothLimits(pack: FairPackage, addons: ChosenAddon[] = []): BoothLimits {
  const extra = (kind: AddonKind) => addons.filter((a) => a.adds === kind).reduce((n, a) => n + a.amount * a.qty, 0);
  return {
    vacancies: pack.max_vacancies + extra('vacancies'),
    rooms: pack.rooms + extra('room'),
    invites: (pack.invites ?? 0) + extra('invites'),
    featured_vacancies: extra('featured_vacancy'),
    talks: pack.talks ?? 0,
  };
}

export function cleanBooth(raw: Record<string, unknown>, fair: Fair, limits: BoothLimits): Cleaned<BoothContent> {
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
    vacancies.push({
      id, title, subject: text(v.subject, 60), grades: text(v.grades, 60), salary_min, salary_max, openings: whole(v.openings, 1, 100, 1),
      ...(v.featured === true ? { featured: true } : {}),
    });
  }
  if (vacancies.length > limits.vacancies) return { ok: false, error: `Your booth allows ${limits.vacancies} vacancies.` };
  const featured = vacancies.filter((v) => v.featured).length;
  if (featured > limits.featured_vacancies) {
    return { ok: false, error: limits.featured_vacancies ? `You bought ${limits.featured_vacancies} featured vacancies.` : 'Buy a featured vacancy add-on to feature a vacancy.' };
  }

  const links = (Array.isArray(raw.room_links) ? raw.room_links : []).map((l) => text(l, 500)).filter(Boolean);
  if (links.some((l) => !httpsUrl(l))) return { ok: false, error: 'Meeting links must start with https://' };
  if (links.length > limits.rooms) return { ok: false, error: `Your booth allows ${limits.rooms} interview rooms.` };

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
  const talks = cleanTalks(raw.talks, fair, limits.talks);
  if (!talks.ok) return talks;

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
      talks: talks.value,
    },
  };
}

// ---------------------------------------------------------------- price

export const couponCode = (v: unknown): string => text(v, 30).toUpperCase().replace(/[^A-Z0-9-]/g, '');

/** Add-ons a school picked, checked against what the fair sells. */
export function chooseAddons(fair: Fair, picked: unknown): Cleaned<ChosenAddon[]> {
  const out: ChosenAddon[] = [];
  const list = picked && typeof picked === 'object' ? (picked as Record<string, unknown>) : {};
  for (const [id, qtyRaw] of Object.entries(list)) {
    const qty = whole(qtyRaw, 0, 50, 0);
    if (!qty) continue;
    const addon = fair.addons.find((a) => a.id === id);
    if (!addon) return { ok: false, error: 'That add-on is no longer sold.' };
    if (qty > addon.max_qty) return { ok: false, error: `You can buy at most ${addon.max_qty} of ${addon.name}.` };
    out.push({ ...addon, qty });
  }
  return { ok: true, value: out };
}

export interface BoothPrice {
  list_inr: number;
  early_bird_inr: number;
  coupon_inr: number;
  /** Before GST. */
  price_inr: number;
}

export const earlyBirdOn = (fair: Pick<Fair, 'early_bird_until' | 'early_bird_percent'>, now: Date): boolean =>
  !!fair.early_bird_until && fair.early_bird_percent > 0 && indiaDay(now) <= fair.early_bird_until;

/** The early-bird discount comes off first, then the coupon. Never below zero. */
export function priceBooth(fair: Fair, pack: FairPackage, addons: ChosenAddon[], coupon: Pick<Coupon, 'percent_off' | 'amount_off_inr'> | null, now: Date): BoothPrice {
  const list = pack.price_inr + addons.reduce((n, a) => n + a.price_inr * a.qty, 0);
  const early = earlyBirdOn(fair, now) ? Math.round((list * fair.early_bird_percent) / 100) : 0;
  const afterEarly = list - early;
  const byCoupon = coupon ? Math.round((afterEarly * coupon.percent_off) / 100) + coupon.amount_off_inr : 0;
  const couponOff = Math.min(afterEarly, byCoupon);
  return { list_inr: list, early_bird_inr: early, coupon_inr: couponOff, price_inr: afterEarly - couponOff };
}

// ---------------------------------------------------------------- fair day

/** The live room is on: the owner set the fair live, or it is a day of an open fair. */
export const liveNow = (fair: Fair, now: Date): boolean =>
  fair.status === 'live' || (fair.status === 'open' && indiaDay(now) >= fair.starts_on && indiaDay(now) <= fair.ends_on);

// ---------------------------------------------------------------- older records

/** Fills in what records saved before a field existed are missing, so the rest of the code can rely on it. */
export function withDefaults<T extends FairRecord>(r: T): T {
  if (r.kind === 'fair') {
    return {
      pass_masterclass_url: '', early_bird_until: '', early_bird_percent: 0, addons: [], sponsors: [], talks: [], guarantee_min: 0, whatsapp_reminders: false,
      ...r,
      packages: r.packages.map((p) => ({ ...p, invites: p.invites ?? 0, talks: p.talks ?? 0 })),
    };
  }
  if (r.kind === 'booth') {
    return {
      addons: [], list_price_inr: r.price_inr, discount_inr: 0, coupon_code: '', talks: [], desk_open: false,
      ...r,
      package: { ...r.package, invites: r.package.invites ?? 0, talks: r.package.talks ?? 0 },
    };
  }
  if (r.kind === 'registration') return { open_to_invites: false, whatsapp_ok: false, blocked: false, ...r };
  return r;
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
