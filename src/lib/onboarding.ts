import type { Candidate, CandidateOnboarding, CandidateOnboardingStep, OnboardingOwner, OnboardingStep, OnboardingTemplate, School } from './types';

/**
 * A joined teacher's onboarding: the school's own checklist (made from the
 * school's words by the AI, or from DEFAULT_STEPS), copied onto the teacher
 * when they join so later edits to the checklist do not change it.
 * Pure: the routes save what these return. Safe to import in the browser.
 */

export const OWNER_LABELS: Record<OnboardingOwner, string> = {
  SCHOOL_ADMIN: 'School admin',
  HR: 'HR',
  IT: 'IT',
  ACCOUNTS: 'Accounts',
  PRINCIPAL: 'Principal',
  TEACHER: 'Teacher',
  OTHER: 'Other',
};
export const OWNERS = Object.keys(OWNER_LABELS) as OnboardingOwner[];

export const MAX_STEPS = 20;
export const MIN_AI_STEPS = 3;
export const MAX_TITLE = 80;
export const MAX_DESCRIPTION = 300;
export const MAX_CAPTURE_LABEL = 60;
export const MAX_DUE_DAYS = 90;
export const MAX_VALUE = 300;
export const MAX_NOTE = 500;

export const DEFAULT_STEPS: OnboardingStep[] = [
  { id: 'school_email', title: 'Give a school email ID', owner: 'IT', due_days: 0, capture: 'text', capture_label: 'Email ID given' },
  { id: 'id_card', title: 'Issue the ID card', owner: 'HR', due_days: 3, capture: 'file', capture_label: 'Photo of the ID card' },
  { id: 'documents', title: 'Collect documents (certificates, ID and address proof, photos)', owner: 'HR', due_days: 3, capture: 'none' },
  { id: 'policy_signed', title: 'Policy handbook read and signed', owner: 'TEACHER', due_days: 5, capture: 'file', capture_label: 'Signed copy' },
  { id: 'payroll', title: 'Send payroll and bank details to accounts', owner: 'ACCOUNTS', due_days: 7, capture: 'none' },
  { id: 'timetable', title: 'Assign timetable and classes', owner: 'PRINCIPAL', due_days: 2, capture: 'text', capture_label: 'Classes given' },
  { id: 'mentor', title: 'Assign a mentor', owner: 'PRINCIPAL', due_days: 2, capture: 'text', capture_label: 'Mentor name' },
  { id: 'first_week', title: 'First-week check-in', owner: 'HR', due_days: 7, capture: 'none', description: 'A short talk on how the first week went and anything they need.' },
];

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

const OWNER_WORDS: [RegExp, OnboardingOwner][] = [
  [/^(school[\s_-]*)?admin/i, 'SCHOOL_ADMIN'],
  [/^(hr|human)/i, 'HR'],
  [/^(it|tech|computer|system)/i, 'IT'],
  [/^(accounts?|finance|payroll)/i, 'ACCOUNTS'],
  [/^(principal|head|coordinator|vice)/i, 'PRINCIPAL'],
  [/^(teacher|new teacher|employee|joinee)/i, 'TEACHER'],
];

export function cleanOwner(v: unknown): OnboardingOwner {
  const s = typeof v === 'string' ? v.trim() : '';
  if ((OWNERS as string[]).includes(s.toUpperCase())) return s.toUpperCase() as OnboardingOwner;
  for (const [re, owner] of OWNER_WORDS) if (re.test(s)) return owner;
  return 'OTHER';
}

export function cleanDueDays(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_DUE_DAYS, Math.round(n)));
}

function newId(taken: Set<string>): string {
  let id = '';
  do id = `step_${Math.random().toString(36).slice(2, 10)}`; while (taken.has(id));
  return id;
}

/**
 * Cleans a checklist from the AI or from the browser: keeps up to 20 steps that
 * have a title, fixes owner, due days and what to record, and drops repeats.
 * Takes an array of steps or `{ steps: [...] }`.
 */
export function cleanSteps(raw: unknown): OnboardingStep[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { steps?: unknown }).steps) ? (raw as { steps: unknown[] }).steps : [];
  const out: OnboardingStep[] = [];
  const ids = new Set<string>();
  const titles = new Set<string>();
  for (const item of list) {
    if (out.length >= MAX_STEPS) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = clip(r.title, MAX_TITLE);
    if (!title || titles.has(title.toLowerCase())) continue;
    titles.add(title.toLowerCase());
    const rawId = typeof r.id === 'string' ? r.id.trim() : '';
    const id = /^[a-z0-9_-]{1,40}$/i.test(rawId) && !ids.has(rawId) ? rawId : newId(ids);
    ids.add(id);
    const capture = r.capture === 'text' || r.capture === 'file' ? r.capture : 'none';
    const step: OnboardingStep = { id, title, owner: cleanOwner(r.owner), due_days: cleanDueDays(r.due_days), capture };
    const description = clip(r.description, MAX_DESCRIPTION);
    if (description) step.description = description;
    const label = capture === 'none' ? '' : clip(r.capture_label, MAX_CAPTURE_LABEL);
    if (label) step.capture_label = label;
    out.push(step);
  }
  return out;
}

/** The day (in India) an ISO time falls on, as YYYY-MM-DD. */
function istDay(iso: string): string {
  const t = new Date(iso).getTime();
  return new Date(t + 330 * 60_000).toISOString().slice(0, 10);
}

/** End of the day (India time) that is `days` after the joining day. */
export function dueAt(joinedAtIso: string, days: number): string {
  const day = istDay(Number.isFinite(new Date(joinedAtIso).getTime()) ? joinedAtIso : new Date().toISOString());
  const end = new Date(`${day}T23:59:59.000+05:30`).getTime() + cleanDueDays(days) * 86_400_000;
  return new Date(end).toISOString();
}

const iso = (now: Date | string | undefined) => (now instanceof Date ? now : now ? new Date(now) : new Date()).toISOString();

/** A teacher's own copy of the checklist, with each step's due date counted from the joining day. */
export function startOnboarding(template: Pick<OnboardingTemplate, 'steps'>, joinedAtIso: string, now?: Date | string): CandidateOnboarding {
  return {
    started_at: iso(now),
    steps: template.steps.map((s) => ({ ...s, due_at: dueAt(joinedAtIso, s.due_days) })),
  };
}

/**
 * For the "Mark joined" action: the onboarding to save on the teacher, or null
 * when there is nothing to do (not joined, already started, or the school has
 * no checklist yet).
 */
export function ensureOnboardingStarted(candidate: Pick<Candidate, 'joined_at' | 'onboarding'>, school: Pick<School, 'onboarding_template'> | null | undefined, now?: Date | string): CandidateOnboarding | null {
  if (!candidate.joined_at || candidate.onboarding) return null;
  const template = school?.onboarding_template;
  if (!template || template.steps.length === 0) return null;
  return startOnboarding(template, candidate.joined_at, now);
}

export interface StepChanges {
  value?: string;
  note?: string;
  file_url?: string;
}

function applyChanges(step: CandidateOnboardingStep, changes: StepChanges): CandidateOnboardingStep {
  const next = { ...step };
  if (changes.value !== undefined) { const v = clip(changes.value, MAX_VALUE); if (v) next.value = v; else delete next.value; }
  if (changes.note !== undefined) {
    const v = typeof changes.note === 'string' ? changes.note.trim().slice(0, MAX_NOTE) : '';
    if (v) next.note = v; else delete next.note;
  }
  if (changes.file_url !== undefined) { const v = cleanFileUrl(changes.file_url); if (v) next.file_url = v; else delete next.file_url; }
  return next;
}

/** An uploaded file of ours, or a plain web link. Anything else is dropped. */
export function cleanFileUrl(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 500) : '';
  if (/^\/api\/media\/[A-Za-z0-9._-]+$/.test(s)) return s;
  if (/^https?:\/\/[^\s<>"']+$/i.test(s)) return s;
  return '';
}

function withCompletion(onb: CandidateOnboarding, steps: CandidateOnboardingStep[], now: string): CandidateOnboarding {
  const allDone = steps.length > 0 && steps.every((s) => !!s.done_at);
  const next: CandidateOnboarding = { ...onb, steps };
  if (allDone) next.completed_at = onb.completed_at ?? now;
  else delete next.completed_at;
  return next;
}

/** Ticks a step. Null when there is no such step. */
export function completeStep(onb: CandidateOnboarding, stepId: string, by: { id: string; name: string }, now?: Date | string, changes: StepChanges = {}): CandidateOnboarding | null {
  if (!onb.steps.some((s) => s.id === stepId)) return null;
  const at = iso(now);
  const steps = onb.steps.map((s) => (s.id === stepId ? { ...applyChanges(s, changes), done_at: s.done_at ?? at, done_by: s.done_by ?? { id: by.id, name: by.name } } : s));
  return withCompletion(onb, steps, at);
}

/** Unticks a step (what was recorded stays). Null when there is no such step. */
export function undoStep(onb: CandidateOnboarding, stepId: string, now?: Date | string): CandidateOnboarding | null {
  if (!onb.steps.some((s) => s.id === stepId)) return null;
  const steps = onb.steps.map((s) => {
    if (s.id !== stepId) return s;
    const next = { ...s };
    delete next.done_at;
    delete next.done_by;
    return next;
  });
  return withCompletion(onb, steps, iso(now));
}

/** Changes what was recorded on a step without ticking it. Null when there is no such step. */
export function updateStep(onb: CandidateOnboarding, stepId: string, changes: StepChanges): CandidateOnboarding | null {
  if (!onb.steps.some((s) => s.id === stepId)) return null;
  return { ...onb, steps: onb.steps.map((s) => (s.id === stepId ? applyChanges(s, changes) : s)) };
}

export function isOverdue(step: CandidateOnboardingStep, now?: Date | string): boolean {
  return !step.done_at && new Date(step.due_at).getTime() < new Date(iso(now)).getTime();
}

export interface OnboardingProgress {
  done: number;
  total: number;
  overdue: number;
  percent: number;
  onboarded: boolean;
}

export function progress(onb: CandidateOnboarding | null | undefined, now?: Date | string): OnboardingProgress {
  const steps = onb?.steps ?? [];
  const done = steps.filter((s) => !!s.done_at).length;
  const total = steps.length;
  return {
    done,
    total,
    overdue: steps.filter((s) => isOverdue(s, now)).length,
    percent: total ? Math.round((done / total) * 100) : 0,
    onboarded: total > 0 && done === total,
  };
}

export type OnboardingStatus = 'not_started' | 'in_progress' | 'onboarded';

export function statusOf(candidate: Pick<Candidate, 'onboarding'>): OnboardingStatus {
  const onb = candidate.onboarding;
  if (!onb || onb.steps.length === 0) return 'not_started';
  return onb.completed_at || progress(onb).onboarded ? 'onboarded' : 'in_progress';
}

export const STATUS_LABELS: Record<OnboardingStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  onboarded: 'Onboarded',
};
