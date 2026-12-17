/**
 * The school's subjects, in one place. A teacher's subject must be a real one:
 * "General" and "All subjects" mean "not chosen yet", so they never pick a test.
 * Pure, so the rules are tested without a page or a server.
 */

import { VACANCY_SUBJECTS } from './subjects';
import { normalizeSubject } from './subjectMatch';

const plain = (s?: string) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// What people type when they mean "no particular subject".
const UNRESOLVED = new Set(['', 'general', 'general subject', 'general subjects', 'all', 'all subject', 'all subjects', 'any', 'any subject', 'na', 'n a', 'none', 'unknown', 'not stated', 'subject not stated', 'subject pending', 'pending', 'not specified', 'not sure']);

/** True for "General", "All subjects", blank and the like: the teacher has not chosen a subject yet. */
export function isUnresolvedSubject(subject?: string): boolean {
  return UNRESOLVED.has(plain(subject));
}

/** Words a CV or a sheet adds around the subject ("physics_teacher", "primary english teacher"). */
const NOISE = /\b(teacher|teachers|facilitator|faculty|tgt|pgt|prt|trained|primary|secondary|senior|junior|middle|school|subject|the|for)\b/g;

/** The school's own spelling of the subject this text names ("physics_teacher" gives "Physics"), or "" when none matches. */
export function matchSubject(raw: string | undefined, list: readonly string[]): string {
  if (!raw || isUnresolvedSubject(raw)) return '';
  const text = plain(raw);
  for (const attempt of [text, text.replace(NOISE, ' ').replace(/\s+/g, ' ').trim()]) {
    if (!attempt) continue;
    const key = normalizeSubject(attempt);
    const hit = list.find((s) => normalizeSubject(s) === key);
    if (hit) return hit;
  }
  return '';
}

/** Every subject the school can pick: the standard list plus its own, each once, never "General". */
export function subjectListFor(schoolSubjects: readonly string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...VACANCY_SUBJECTS, ...schoolSubjects]) {
    const name = raw.trim();
    if (!name || isUnresolvedSubject(name)) continue;
    const key = normalizeSubject(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** The school's own subjects with the placeholders taken out ("All subjects" is not a subject). */
export function ownSubjects(schoolSubjects: readonly string[] = []): string[] {
  return schoolSubjects.map((s) => s.trim()).filter((s) => s && !isUnresolvedSubject(s));
}

/** Checks a subject someone wants to add. Returns the school's existing spelling when it is already there. */
export function addSubject(existing: readonly string[], input: unknown): { ok: true; subject: string; existed: boolean } | { ok: false; error: string } {
  const name = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 40) return { ok: false, error: 'A subject name is 2 to 40 letters.' };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &/'’().+-]*$/u.test(name)) return { ok: false, error: 'Use letters, numbers and spaces only.' };
  if (isUnresolvedSubject(name)) return { ok: false, error: '"General" and "All subjects" are not subjects. Add the actual subject, such as Biology.' };
  const known = subjectListFor(existing).find((s) => normalizeSubject(s) === normalizeSubject(name));
  return known ? { ok: true, subject: known, existed: true } : { ok: true, subject: name, existed: false };
}

// Other ways teachers say a subject, for the suggestions only.
const ALIASES: Record<string, string> = {
  mathematics: 'maths|math', social: 'social science|social studies|sst', 'pre primary': 'montessori|kindergarten|nursery|pre primary|preprimary',
  'computer science': 'computer science|computers|computer applications', 'ict/ai': 'ict',
};

/**
 * The one subject a teacher's own words point to, or null when they name none or
 * several. A suggestion for a person to confirm, never a decision.
 */
export function suggestSubject(texts: readonly string[], list: readonly string[]): string | null {
  const haystack = ` ${plain(texts.join(' . '))} `;
  const found = new Set<string>();
  for (const subject of list) {
    const names = [plain(subject), ...(ALIASES[plain(subject)] ?? '').split('|').filter(Boolean)];
    if (names.some((n) => n && haystack.includes(` ${n} `))) found.add(subject);
  }
  return found.size === 1 ? [...found][0] : null;
}
