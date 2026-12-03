/**
 * A teacher's profile page: what a teacher shows the world about their work,
 * on top of the account profile (subjects, grades, boards, about). Safe to
 * import in the browser: types and the rules that check what a teacher types.
 *
 * Never on the page, whatever the visibility: email, phone number. Expected
 * salary and notice period are shown to signed-in school staff only.
 */

export type Visibility = 'public' | 'schools' | 'hidden';
export const VISIBILITIES: { id: Visibility; label: string; help: string }[] = [
  { id: 'public', label: 'Everyone', help: 'Anyone with the link can see it, and search engines may list it.' },
  { id: 'schools', label: 'Schools only', help: 'Only staff of schools signed in to Edcruiter can see it.' },
  { id: 'hidden', label: 'Only me', help: 'Nobody else can see it.' },
];

export interface Job {
  id: string;
  school: string;
  role: string;
  city: string;
  /** YYYY-MM */
  start: string;
  /** YYYY-MM, or '' while it is the current job. */
  end: string;
  current: boolean;
  about: string;
}

export interface Study {
  id: string;
  degree: string;
  institution: string;
  year: string;
  score: string;
}

export interface Certificate {
  id: string;
  name: string;
  issuer: string;
  year: string;
  score: string;
}

export interface TeacherPage {
  teacher_id: string;
  handle: string;
  visibility: Visibility;
  open_to_work: boolean;
  headline: string;
  /** A small square JPEG as a data URL, or ''. */
  photo: string;
  /** A link to a short demo lesson on YouTube, Google Drive or Vimeo, or ''. */
  demo_video_url: string;
  experience: Job[];
  education: Study[];
  certificates: Certificate[];
  skills: string[];
  created_at: string;
  updated_at: string;
}

export const LIMITS = {
  headline: 120,
  jobs: 15,
  studies: 10,
  certificates: 15,
  skills: 20,
  skill: 40,
  about: 400,
  /** Characters of the photo's data URL: a 320 px JPEG is about 30,000. */
  photo: 200_000,
};

/** Addresses that would clash with pages or mislead. */
const RESERVED = new Set(['admin', 'edcruiter', 'support', 'help', 'login', 'signup', 'teacher', 'teachers', 'school', 'schools', 'jobs', 'api', 'new', 'edit', 'me', 'settings', 'about', 'official']);

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, max) : '';
const line = (v: unknown, max: number): string => text(v, max).replace(/\n+/g, ' ');

export class PageInputError extends Error {}

const MONTH = /^(19[5-9]\d|20\d\d)-(0[1-9]|1[0-2])$/;
const YEAR = /^(19[5-9]\d|20\d\d)$/;

function month(v: unknown, label: string): string {
  const s = line(v, 7);
  if (!s) return '';
  if (!MONTH.test(s)) throw new PageInputError(`${label}: choose a month and year.`);
  return s;
}

function year(v: unknown): string {
  const s = line(v, 4);
  return YEAR.test(s) ? s : '';
}

const idOf = (v: unknown, i: number): string => {
  const s = line(v, 40).replace(/[^a-zA-Z0-9_-]/g, '');
  return s || `i${i}_${Math.random().toString(36).slice(2, 8)}`;
};

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function cleanJobs(v: unknown): Job[] {
  const out: Job[] = [];
  list(v).slice(0, LIMITS.jobs).forEach((raw, i) => {
    const r = obj(raw);
    const school = line(r.school, 120);
    const role = line(r.role, 80);
    if (!school && !role) return;
    if (!school) throw new PageInputError('Each job needs the school’s name.');
    const current = r.current === true;
    const start = month(r.start, school);
    const end = current ? '' : month(r.end, school);
    if (start && end && end < start) throw new PageInputError(`${school}: the end is before the start.`);
    out.push({ id: idOf(r.id, i), school, role, city: line(r.city, 60), start, end, current, about: text(r.about, LIMITS.about) });
  });
  // Newest first: current jobs, then by start date.
  return out.sort((a, b) => Number(b.current) - Number(a.current) || (b.end || b.start).localeCompare(a.end || a.start));
}

export function cleanStudies(v: unknown): Study[] {
  const out: Study[] = [];
  list(v).slice(0, LIMITS.studies).forEach((raw, i) => {
    const r = obj(raw);
    const degree = line(r.degree, 100);
    const institution = line(r.institution, 120);
    if (!degree && !institution) return;
    if (!degree) throw new PageInputError('Each qualification needs its name, such as B.Ed.');
    out.push({ id: idOf(r.id, i), degree, institution, year: year(r.year), score: line(r.score, 30) });
  });
  return out.sort((a, b) => b.year.localeCompare(a.year));
}

export function cleanCertificates(v: unknown): Certificate[] {
  const out: Certificate[] = [];
  list(v).slice(0, LIMITS.certificates).forEach((raw, i) => {
    const r = obj(raw);
    const name = line(r.name, 100);
    if (!name) return;
    out.push({ id: idOf(r.id, i), name, issuer: line(r.issuer, 100), year: year(r.year), score: line(r.score, 30) });
  });
  return out;
}

export function cleanSkills(v: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const items = typeof v === 'string' ? v.split(',') : list(v);
  for (const raw of items) {
    const s = line(raw, LIMITS.skill);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= LIMITS.skills) break;
  }
  return out;
}

/** Only https links to the video sites schools can open without an account. */
export function cleanVideoUrl(v: unknown): string {
  const s = line(v, 300);
  if (!s) return '';
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new PageInputError('The demo video link is not a web address.');
  }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const ok = ['youtube.com', 'youtu.be', 'drive.google.com', 'vimeo.com', 'player.vimeo.com'].includes(host);
  if (url.protocol !== 'https:' || !ok) throw new PageInputError('Use a YouTube, Google Drive or Vimeo link for the demo video.');
  return url.toString();
}

export function cleanPhoto(v: unknown): string {
  if (typeof v !== 'string' || !v) return '';
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) throw new PageInputError('The photo could not be read. Choose a JPG or PNG picture.');
  if (v.length > LIMITS.photo) throw new PageInputError('The photo is too large. Choose a smaller picture.');
  return v;
}

export function cleanHandle(v: unknown): string {
  const s = line(v, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(s) || s.includes('--') || s.endsWith('-')) {
    throw new PageInputError('Your page address can use 3 to 40 small letters, numbers and single dashes.');
  }
  if (RESERVED.has(s)) throw new PageInputError('That page address is not available. Try another.');
  return s;
}

/** A first address from the teacher's name, made unique with a short random ending. */
export function handleFromName(name: string, random: string): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  return `${base.length >= 2 ? base : 'teacher'}-${random}`.slice(0, 40);
}

export function isVisibility(v: unknown): v is Visibility {
  return v === 'public' || v === 'schools' || v === 'hidden';
}

/** Everything a teacher may change, checked. Throws PageInputError with plain words. */
export function cleanPageInput(raw: Record<string, unknown>): Partial<TeacherPage> {
  const out: Partial<TeacherPage> = {};
  if (raw.handle !== undefined) out.handle = cleanHandle(raw.handle);
  if (raw.visibility !== undefined) {
    if (!isVisibility(raw.visibility)) throw new PageInputError('Choose who can see your page.');
    out.visibility = raw.visibility;
  }
  if (raw.open_to_work !== undefined) out.open_to_work = raw.open_to_work === true;
  if (raw.headline !== undefined) out.headline = line(raw.headline, LIMITS.headline);
  if (raw.photo !== undefined) out.photo = cleanPhoto(raw.photo);
  if (raw.demo_video_url !== undefined) out.demo_video_url = cleanVideoUrl(raw.demo_video_url);
  if (raw.experience !== undefined) out.experience = cleanJobs(raw.experience);
  if (raw.education !== undefined) out.education = cleanStudies(raw.education);
  if (raw.certificates !== undefined) out.certificates = cleanCertificates(raw.certificates);
  if (raw.skills !== undefined) out.skills = cleanSkills(raw.skills);
  return out;
}

// ---------------------------------------------------------------- completeness

/** The profile fields completeness also looks at (from the account profile). */
export interface ProfileBits {
  location: string;
  subjects: string[];
  grades: string[];
  boards: string[];
  qualification: string;
  about: string;
}

const STEPS: { id: string; points: number; tip: string; done: (p: TeacherPage, a: ProfileBits) => boolean }[] = [
  { id: 'photo', points: 10, tip: 'Add a clear photo of your face.', done: (p) => !!p.photo },
  { id: 'headline', points: 10, tip: 'Write a one-line headline, such as “Maths teacher, CBSE, grades 6–10”.', done: (p) => p.headline.length >= 10 },
  { id: 'about', points: 10, tip: 'Write a few lines about how you teach.', done: (_, a) => a.about.length >= 60 },
  { id: 'subjects', points: 10, tip: 'Add the subjects you teach.', done: (_, a) => a.subjects.length > 0 },
  { id: 'grades', points: 5, tip: 'Add the grades you teach.', done: (_, a) => a.grades.length > 0 },
  { id: 'boards', points: 5, tip: 'Add the boards you have taught.', done: (_, a) => a.boards.length > 0 },
  { id: 'location', points: 5, tip: 'Add where you live.', done: (_, a) => !!a.location },
  { id: 'qualification', points: 5, tip: 'Add your highest qualification.', done: (_, a) => !!a.qualification },
  { id: 'experience', points: 15, tip: 'Add the schools you have taught at.', done: (p) => p.experience.length > 0 },
  { id: 'education', points: 10, tip: 'Add your degrees, such as B.Ed.', done: (p) => p.education.length > 0 },
  { id: 'certificates', points: 5, tip: 'Add certificates, such as CTET or TET.', done: (p) => p.certificates.length > 0 },
  { id: 'skills', points: 5, tip: 'Add at least three skills.', done: (p) => p.skills.length >= 3 },
  { id: 'video', points: 5, tip: 'Add a link to a short demo lesson.', done: (p) => !!p.demo_video_url },
];

export function completeness(page: TeacherPage, profile: ProfileBits): { percent: number; next: string[] } {
  let percent = 0;
  const next: string[] = [];
  for (const step of STEPS) {
    if (step.done(page, profile)) percent += step.points;
    else next.push(step.tip);
  }
  return { percent, next };
}

/** The address to show a demo video inside the page, or null when it can only be linked to. */
export function videoEmbedUrl(link: string): string | null {
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const clean = (id: string | null | undefined) => (id && /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : null);
  if (host === 'youtu.be') { const id = clean(url.pathname.slice(1)); return id ? `https://www.youtube-nocookie.com/embed/${id}` : null; }
  if (host === 'youtube.com') {
    const id = clean(url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]);
    return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === 'drive.google.com') { const id = clean(url.pathname.match(/\/file\/d\/([^/]+)/)?.[1]); return id ? `https://drive.google.com/file/d/${id}/preview` : null; }
  if (host === 'vimeo.com') { const id = url.pathname.match(/^\/(\d{5,12})/)?.[1]; return id ? `https://player.vimeo.com/video/${id}` : null; }
  if (host === 'player.vimeo.com') return url.toString();
  return null;
}

/** "Jun 2019 – now", "2015 – 2018" style dates for a job. */
export function jobDates(job: Pick<Job, 'start' | 'end' | 'current'>): string {
  const fmt = (m: string) => {
    if (!m) return '';
    const [y, mo] = m.split('-');
    return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(mo) - 1]} ${y}`;
  };
  const from = fmt(job.start);
  const to = job.current ? 'now' : fmt(job.end);
  return from && to ? `${from} – ${to}` : from || to;
}
