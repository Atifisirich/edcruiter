/**
 * What teacher accounts do. The API routes only read the request and write the
 * response; the rules live here. Server only.
 *
 * The rules that must never be broken (see types.ts and DESIGN.md):
 *   - an application is linked only by proof: its own link was opened, the
 *     person applied while signed in, or they verified the email it carries;
 *   - a teacher is never shown scores, notes, reasons or anyone else's record;
 *   - a school learns only whether one of its own candidates has an account.
 */
import type { NextRequest } from 'next/server';
import { passwordFingerprint } from '../accountService';
import { db } from '../db';
import { sendEmail } from '../emailClient';
import { escapeHtml } from '../escapeHtml';
import { appOrigin } from '../googleOAuth';
import { cleanGrades } from '../grades';
import { stepsFor, modeOf } from '../interviewMode';
import { phoneKey } from '../leadLists';
import { clear, hit } from '../loginThrottle';
import { hashPassword, isValidEmail, normalizeEmail, passwordProblem, spendTimeLikeAPasswordCheck, verifyPassword } from '../password';
import { readSalaryInput } from '../salary';
import { createPurposeToken, readPurposeToken, type CandidateSession } from '../session';
import { cleanBoards, cleanText } from '../teacherProfile';
import type { Candidate } from '../types';
import { TEACHER_COOKIE, teacherFromRequest } from './session';
import { getTeacherStore } from './store';
import { isUnresolvedSubject } from '../subjectCatalog';
import { DuplicateTeacherError, type Teacher, type TeacherProfile, type TeacherStore } from './types';

export const TERMS_VERSION = '2026-11-30';

const RESET_PURPOSE = 'teacher_reset';
const VERIFY_PURPOSE = 'teacher_verify';
const RESET_LIFETIME_SEC = 60 * 60;
const VERIFY_LIFETIME_SEC = 24 * 60 * 60;
const HOUR_MS = 60 * 60_000;
const LOCK_WINDOW_MS = 15 * 60_000;
const MAX_WRONG_PASSWORDS = 10;
/** How long an application or a school's page may wait on the account database. */
const SIDE_TASK_TIMEOUT_MS = 4000;

export type Me = { id: string; name: string; email: string | null; phone: string | null; email_verified: boolean; profile: TeacherProfile };
export type Claim = { school_name: string; name: string; email: string | null; phone_last4: string | null; linked: boolean; account_exists: boolean };
export type ApplicationStatus = 'Not started' | 'In progress' | 'Test completed' | 'Interview booked' | 'Closed';
export type Application = { candidate_id: string; school_name: string; post: string; applied_on: string; status: ApplicationStatus };
export type RegistrationStage = 'Link sent' | 'Registered' | 'Test started' | 'Test completed' | 'Interview booked';
export type Registrations = {
  enabled: boolean;
  link_sent: number;
  registered: number;
  started: number;
  completed: number;
  accounts: number;
  people: Record<string, { stage: RegistrationStage; account: boolean }>;
};

/** A refusal with a message the person can read. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

const SIGN_IN_INSTEAD = 'There is already an account with this email or mobile number. Sign in, then add this application to your account.';
const LINK_SPENT = 'This link has expired or was already used. Ask for a new one.';
const WRONG_SIGN_IN = 'The email or mobile number, or the password, is not right.';

// ---------------------------------------------------------------- candidates

/** A person still on a lead list has not applied, so their record is never treated as an application. */
function isApplication(c: Candidate | undefined): c is Candidate {
  return !!c && (!c.lead || c.lead.status === 'moved');
}

function applicationRecord(schoolId: string, candidateId: string): Candidate | null {
  const c = db.getCandidateById(schoolId, candidateId);
  return isApplication(c) ? c : null;
}

/** The record behind a candidate session, only if it really belongs to the school in the session. */
export function sessionCandidate(session: CandidateSession | null): Candidate | null {
  return session ? applicationRecord(session.school_id, session.cid) : null;
}

/** The email on a record, unless it is missing or the placeholder given to people without one. */
function realEmail(value: string | undefined): string | null {
  const email = normalizeEmail(value);
  return isValidEmail(email) && !email.endsWith('.local') ? email : null;
}

async function isLinked(store: TeacherStore, c: Candidate): Promise<boolean> {
  return (await store.linkedCandidateIds(c.school_id, [c.id])).includes(c.id);
}

async function accountFor(store: TeacherStore, email: string | null, phone: string | null): Promise<Teacher | null> {
  return (email ? await store.getTeacherByEmail(email) : null) ?? (phone ? await store.getTeacherByPhone(phone) : null);
}

function progressOf(c: Candidate) {
  const done = new Set<string>(db.getStageResultsByCandidate(c.school_id, c.id).map((r) => r.stage_key));
  const ai = c.ai_interview?.status;
  const steps = stepsFor(modeOf(c));
  const completed = steps.every((k) => (k === 'ai_interview' ? ai === 'completed' : done.has(k)));
  const started = completed || done.size > 0 || ai === 'in_progress' || ai === 'completed' || db.getStageAttempts(c.school_id, c.id).length > 0;
  return {
    registered: Boolean(c.dob || c.resume_url),
    started,
    completed,
    interview: db.getScheduledInterviewsByCandidate(c.school_id, c.id).some((i) => i.status === 'scheduled'),
  };
}

function applicationStatus(c: Candidate): ApplicationStatus {
  // A school's decision shows only once the candidate has been told of it.
  if (c.outcome_notified_at || c.rejected_by_candidate_at) return 'Closed';
  const p = progressOf(c);
  if (p.interview) return 'Interview booked';
  if (p.completed) return 'Test completed';
  return p.started ? 'In progress' : 'Not started';
}

function postOf(c: Candidate): string {
  const job = c.job_id ? db.getJobById(c.job_id) : undefined;
  if (job && job.school_id === c.school_id && job.title) return job.title;
  if (isUnresolvedSubject(c.applied_subject)) return 'Teaching post';
  return c.applied_segment ? `${c.applied_subject}, ${c.applied_segment}` : c.applied_subject;
}

// ---------------------------------------------------------------- account views

function emptyProfile(teacherId: string): TeacherProfile {
  return {
    teacher_id: teacherId, location: '', subjects: [], grades: [], boards: [], languages: [], qualification: '',
    experience_band: '', current_employer: '', expected_salary_monthly: null, notice_period: '', about: '',
    updated_at: new Date().toISOString(),
  };
}

/** What the browser may know about the account. Never the password hash. */
export async function meOf(store: TeacherStore, teacher: Teacher): Promise<Me> {
  return {
    id: teacher.id,
    name: teacher.name,
    email: teacher.email,
    phone: teacher.phone,
    email_verified: Boolean(teacher.email_verified_at),
    profile: (await store.getProfile(teacher.id)) ?? emptyProfile(teacher.id),
  };
}

export async function claimFor(store: TeacherStore, session: CandidateSession | null): Promise<Claim | null> {
  const c = sessionCandidate(session);
  if (!c) return null;
  const email = realEmail(c.email);
  const phone = phoneKey(c.phone) || null;
  const linked = await isLinked(store, c);
  return {
    school_name: db.getSchoolById(c.school_id)?.name ?? '',
    name: c.name,
    email,
    phone_last4: phone ? phone.slice(-4) : null,
    linked,
    account_exists: linked || Boolean(await accountFor(store, email, phone)),
  };
}

// ---------------------------------------------------------------- sign-up, sign-in, linking

const listOf = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((v) => cleanText(v, 60)).filter(Boolean))].slice(0, 20);
};

function profileFromCandidate(teacherId: string, c: Candidate): TeacherProfile {
  return {
    ...emptyProfile(teacherId),
    location: cleanText(c.current_location),
    subjects: !isUnresolvedSubject(c.applied_subject) ? listOf([c.applied_subject]) : [],
    grades: cleanGrades(c.applied_grades),
    boards: cleanBoards(c.boards_taught),
    languages: listOf(c.languages),
    qualification: cleanText(c.qualification, 200),
    experience_band: cleanText(c.experience_band, 40),
    current_employer: cleanText(c.prior_org, 120),
    expected_salary_monthly: c.expected_salary_monthly ?? null,
    notice_period: cleanText(c.notice_period, 40),
  };
}

/**
 * Creates an account for the person whose application link is open in this
 * browser. Their name and phone come from that record, never from the request.
 */
export async function signUp(store: TeacherStore, session: CandidateSession | null, body: Record<string, unknown>): Promise<Teacher> {
  const c = sessionCandidate(session);
  if (!c) throw new ApiError(403, 'Open your application link first, then create your account.');
  if (body.accept_terms !== true) throw new ApiError(400, 'Accept the terms and privacy policy to create an account.');

  let email = realEmail(c.email);
  const typed = normalizeEmail(body.email);
  if (!email && typed) {
    if (!isValidEmail(typed) || typed.endsWith('.local')) throw new ApiError(400, 'Enter a valid email address.');
    email = typed;
  }
  const phone = phoneKey(c.phone) || null;
  if (!email && !phone) throw new ApiError(400, 'Enter your email address.');

  const password = typeof body.password === 'string' ? body.password : '';
  const problem = passwordProblem(password, email ?? undefined);
  if (problem) throw new ApiError(400, problem);

  if (await isLinked(store, c)) throw new ApiError(409, 'This application already belongs to an account. Sign in instead.');
  if (await accountFor(store, email, phone)) throw new ApiError(409, SIGN_IN_INSTEAD);

  let teacher: Teacher;
  try {
    teacher = await store.createTeacher({ name: cleanText(c.name, 120) || 'Teacher', email, phone, password_hash: await hashPassword(password) });
  } catch (e) {
    if (e instanceof DuplicateTeacherError) throw new ApiError(409, SIGN_IN_INSTEAD);
    throw e;
  }

  // All or nothing: an account without its consent or application would be stuck.
  try {
    if (!(await store.linkApplication({ teacher_id: teacher.id, candidate_id: c.id, school_id: c.school_id, source: 'invite' }))) {
      throw new ApiError(409, 'This application already belongs to an account. Sign in instead.');
    }
    await store.saveProfile(profileFromCandidate(teacher.id, c));
    await store.addConsent({ teacher_id: teacher.id, kind: 'account_terms', version: TERMS_VERSION });
  } catch (e) {
    await store.deleteTeacher(teacher.id).catch(() => undefined);
    throw e;
  }
  return teacher;
}

/**
 * Creates an account for a teacher who came from a fair, with no application
 * link. Nothing here is proof of anything: no application is linked until they
 * confirm the email address or open an application link.
 */
export async function signUpForFair(store: TeacherStore, body: Record<string, unknown>): Promise<Teacher> {
  if (body.accept_terms !== true) throw new ApiError(400, 'Accept the terms and privacy policy to create an account.');
  const name = cleanText(body.name, 120);
  const email = normalizeEmail(body.email);
  const phone = phoneKey(typeof body.phone === 'string' ? body.phone : '') || null;
  if (!name) throw new ApiError(400, 'Enter your name.');
  if (!isValidEmail(email) || email.endsWith('.local')) throw new ApiError(400, 'Enter a valid email address.');
  if (!phone || phone.length !== 10) throw new ApiError(400, 'Enter your 10 digit mobile number.');
  const password = typeof body.password === 'string' ? body.password : '';
  const problem = passwordProblem(password, email);
  if (problem) throw new ApiError(400, problem);
  if (await accountFor(store, email, phone)) throw new ApiError(409, 'There is already an account with this email or mobile number. Sign in instead.');

  let teacher: Teacher;
  try {
    teacher = await store.createTeacher({ name, email, phone, password_hash: await hashPassword(password) });
  } catch (e) {
    if (e instanceof DuplicateTeacherError) throw new ApiError(409, 'There is already an account with this email or mobile number. Sign in instead.');
    throw e;
  }
  try {
    await store.addConsent({ teacher_id: teacher.id, kind: 'account_terms', version: TERMS_VERSION });
  } catch (e) {
    await store.deleteTeacher(teacher.id).catch(() => undefined);
    throw e;
  }
  return teacher;
}

/** An email address, or a phone number in any common spelling. */
function findByIdentifier(store: TeacherStore, identifier: string): Promise<Teacher | null> {
  if (identifier.includes('@')) return store.getTeacherByEmail(normalizeEmail(identifier));
  const phone = /^[+\d\s().-]+$/.test(identifier) ? phoneKey(identifier) : '';
  return phone ? store.getTeacherByPhone(phone) : Promise.resolve(null);
}

/** The same spelling for every way of typing one identifier, so a guesser cannot dodge the limit. */
const throttleKey = (identifier: string) => `teacher-login:${identifier.includes('@') ? normalizeEmail(identifier) : phoneKey(identifier) || identifier.trim().toLowerCase()}`;

/** Counts the attempt before checking it, so a burst of parallel guesses cannot all get through. */
function countAttempt(key: string): void {
  if (!hit(key, MAX_WRONG_PASSWORDS, LOCK_WINDOW_MS)) {
    throw new ApiError(429, 'Too many wrong passwords. Wait 15 minutes and try again.');
  }
}

export async function logIn(store: TeacherStore, body: Record<string, unknown>): Promise<Teacher> {
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim().slice(0, 254) : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!identifier || !password) throw new ApiError(400, 'Enter your email or mobile number, and your password.');

  const key = throttleKey(identifier);
  countAttempt(key);

  const teacher = password.length <= 128 ? await findByIdentifier(store, identifier) : null;
  let ok = false;
  if (teacher) ok = await verifyPassword(password, teacher.password_hash);
  else await spendTimeLikeAPasswordCheck(password.slice(0, 128));
  if (!teacher || !ok) throw new ApiError(401, WRONG_SIGN_IN);

  clear(key);
  await store.updateTeacher(teacher.id, { last_login_at: new Date().toISOString() }).catch(() => undefined);
  return teacher;
}

/** Adds the application open in this browser to the signed-in account. False when it is someone else's. */
export async function linkSessionApplication(store: TeacherStore, teacher: Teacher, session: CandidateSession | null): Promise<boolean> {
  const c = sessionCandidate(session);
  if (!c) throw new ApiError(400, 'Open your application link first, then add it to your account.');
  return store.linkApplication({ teacher_id: teacher.id, candidate_id: c.id, school_id: c.school_id, source: 'invite' });
}

/** True when this account holds the application the browser's candidate cookie opens. */
export async function ownsSessionApplication(store: TeacherStore, teacher: Teacher, session: CandidateSession | null): Promise<boolean> {
  if (!session) return false;
  const links = await store.listApplications(teacher.id);
  return links.some((l) => l.candidate_id === session.cid && l.school_id === session.school_id);
}

// ---------------------------------------------------------------- profile and applications

export async function saveProfile(store: TeacherStore, teacher: Teacher, body: Record<string, unknown>): Promise<TeacherProfile> {
  const next = { ...((await store.getProfile(teacher.id)) ?? emptyProfile(teacher.id)) };
  // A field left out of the request stays as it is.
  const sent = (k: string) => body[k] !== undefined;
  if (sent('location')) next.location = cleanText(body.location);
  if (sent('subjects')) next.subjects = listOf(body.subjects);
  if (sent('grades')) next.grades = cleanGrades(body.grades);
  if (sent('boards')) next.boards = cleanBoards(body.boards);
  if (sent('languages')) next.languages = listOf(body.languages);
  if (sent('qualification')) next.qualification = cleanText(body.qualification, 200);
  if (sent('experience_band')) next.experience_band = cleanText(body.experience_band, 40);
  if (sent('current_employer')) next.current_employer = cleanText(body.current_employer, 120);
  if (sent('notice_period')) next.notice_period = cleanText(body.notice_period, 40);
  if (sent('about')) next.about = typeof body.about === 'string' ? body.about.replace(/\r\n?/g, '\n').trim().slice(0, 1000) : '';
  if (sent('expected_salary_monthly')) {
    const salary = readSalaryInput(body.expected_salary_monthly, 'Expected salary');
    if (!salary.ok) throw new ApiError(400, salary.error);
    next.expected_salary_monthly = salary.monthly;
  }
  return store.saveProfile({ ...next, teacher_id: teacher.id, updated_at: new Date().toISOString() });
}

export async function applicationsOf(store: TeacherStore, teacher: Teacher): Promise<Application[]> {
  const out: Application[] = [];
  for (const link of await store.listApplications(teacher.id)) {
    const c = applicationRecord(link.school_id, link.candidate_id);
    if (!c) continue;
    out.push({
      candidate_id: c.id,
      school_name: db.getSchoolById(c.school_id)?.name ?? '',
      post: postOf(c),
      applied_on: c.created_at,
      status: applicationStatus(c),
      // The private link to answer an offer letter, once the school has sent one (see offerResponse.ts).
      ...(c.offer_letter_sent_at && c.offer_token ? { offer_token: c.offer_token } : {}),
    });
  }
  return out.sort((a, b) => b.applied_on.localeCompare(a.applied_on));
}

/** The record to open, only when it is linked to this teacher. */
export async function applicationToOpen(store: TeacherStore, teacher: Teacher, candidateId: unknown): Promise<Candidate> {
  const link = (await store.listApplications(teacher.id)).find((l) => l.candidate_id === candidateId);
  const c = link ? applicationRecord(link.school_id, link.candidate_id) : null;
  if (!c) throw new ApiError(404, 'That application is not in your account.');
  return c;
}

// ---------------------------------------------------------------- emails

async function sendLinkEmail(to: string, name: string, w: { subject: string; line: string; button: string; lifetime: string }, link: string): Promise<boolean> {
  const greeting = `Hello ${name},`;
  const outcome = await sendEmail({
    to,
    subject: w.subject,
    text: [greeting, w.line, `${w.button}:\n${link}`, `This link works for ${w.lifetime}. If you did not ask for it, ignore this email.`, '— Edcruiter'].join('\n\n'),
    html: [
      `<p>${escapeHtml(greeting)}</p>`,
      `<p>${escapeHtml(w.line)}</p>`,
      `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#4f46e5;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold">${escapeHtml(w.button)}</a></p>`,
      `<p style="color:#64748b;font-size:13px">This link works for ${w.lifetime}. If you did not ask for it, ignore this email.</p>`,
      '<p>— Edcruiter</p>',
    ].join(''),
  });
  // In development, with no email service, the link goes to the server log so the flow can be tried.
  if (!outcome.ok && outcome.reason === 'not_configured' && process.env.NODE_ENV !== 'production') {
    console.info(`[email:dev] ${w.subject} for ${to}\n${link}`);
  }
  return outcome.ok;
}

export async function sendVerification(teacher: Teacher): Promise<boolean> {
  if (!teacher.email) throw new ApiError(400, 'Your account has no email address.');
  if (teacher.email_verified_at) return false;
  if (!hit(`teacher-verify-mail:${teacher.id}`, 3, HOUR_MS)) {
    throw new ApiError(429, 'We have already sent a few emails. Check your inbox, or try again in an hour.');
  }
  const token = createPurposeToken(VERIFY_PURPOSE, { tid: teacher.id, email: teacher.email }, VERIFY_LIFETIME_SEC);
  return sendLinkEmail(
    teacher.email,
    teacher.name,
    { subject: 'Confirm your email for your Edcruiter teacher account', line: 'Confirm that this is your email address. Sign in to your account first, then open this link on the same device.', button: 'Confirm my email', lifetime: '24 hours' },
    `${appOrigin()}/api/teacher-account/verify-email?token=${encodeURIComponent(token)}`
  );
}

/**
 * Spends a verification link. It counts only for the account signed in on this
 * browser: otherwise someone who typed another person's address into their own
 * account would get that person's applications the moment they tapped the email.
 */
export async function verifyEmail(store: TeacherStore, signedIn: Teacher | null, token: string | undefined): Promise<'verified' | 'signin' | 'invalid'> {
  const data = readPurposeToken(token, VERIFY_PURPOSE);
  if (!data?.tid || !data.email) return 'invalid';
  if (!signedIn || signedIn.id !== data.tid) return 'signin';
  if (!signedIn.email || signedIn.email !== data.email) return 'invalid';

  // Linked first, so that a failure half way can be retried with the same link.
  for (const c of db.findCandidatesByEmail(signedIn.email).filter(isApplication)) {
    if (realEmail(c.email) !== signedIn.email) continue;
    await store.linkApplication({ teacher_id: signedIn.id, candidate_id: c.id, school_id: c.school_id, source: 'email_match' });
  }
  if (!signedIn.email_verified_at) await store.updateTeacher(signedIn.id, { email_verified_at: new Date().toISOString() });
  return 'verified';
}

/**
 * Whether a reset link may go to the account's address: it was verified, or it
 * is the address on one of the account's own applications. One typed at
 * sign-up and never proven could belong to a stranger.
 */
async function emailIsProven(store: TeacherStore, teacher: Teacher): Promise<boolean> {
  if (teacher.email_verified_at) return true;
  const links = await store.listApplications(teacher.id);
  return links.some((l) => realEmail(applicationRecord(l.school_id, l.candidate_id)?.email) === teacher.email);
}

/** Emails a reset link if there is an account with an email. Says nothing either way. */
export async function sendResetLink(store: TeacherStore, identifierRaw: unknown): Promise<void> {
  const identifier = typeof identifierRaw === 'string' ? identifierRaw.trim().slice(0, 254) : '';
  if (!identifier) return;
  const teacher = await findByIdentifier(store, identifier);
  if (!teacher?.email || !(await emailIsProven(store, teacher)) || !hit(`teacher-reset-mail:${teacher.id}`, 3, HOUR_MS)) return;
  const token = createPurposeToken(RESET_PURPOSE, { tid: teacher.id, pf: passwordFingerprint(teacher.password_hash) }, RESET_LIFETIME_SEC);
  await sendLinkEmail(
    teacher.email,
    teacher.name,
    { subject: 'Reset your Edcruiter teacher account password', line: 'Someone asked to reset the password for your teacher account. If it was you, choose a new one below.', button: 'Choose a new password', lifetime: '1 hour' },
    `${appOrigin()}/teacher/account/reset?token=${encodeURIComponent(token)}`
  );
}

// Two requests with the same link at the same moment must not both succeed.
const resetting = new Set<string>();

export async function resetPassword(store: TeacherStore, token: unknown, password: unknown): Promise<void> {
  const data = readPurposeToken(typeof token === 'string' ? token : undefined, RESET_PURPOSE);
  if (!data?.tid || resetting.has(data.tid)) throw new ApiError(410, LINK_SPENT);
  resetting.add(data.tid);
  try {
    const teacher = await store.getTeacherById(data.tid);
    if (!teacher || passwordFingerprint(teacher.password_hash) !== data.pf) throw new ApiError(410, LINK_SPENT);
    const next = typeof password === 'string' ? password : '';
    const problem = passwordProblem(next, teacher.email ?? undefined);
    if (problem) throw new ApiError(400, problem);
    await store.updateTeacher(teacher.id, { password_hash: await hashPassword(next) });
    if (teacher.email) clear(throttleKey(teacher.email));
    if (teacher.phone) clear(throttleKey(teacher.phone));
  } finally {
    resetting.delete(data.tid);
  }
}

export async function deleteAccount(store: TeacherStore, teacher: Teacher, password: unknown): Promise<void> {
  const key = `teacher-delete:${teacher.id}`;
  countAttempt(key);
  if (typeof password !== 'string' || !(await verifyPassword(password.slice(0, 129), teacher.password_hash))) {
    // 403, not 401: they are still signed in, only the password was wrong.
    throw new ApiError(403, 'That password is not right.');
  }
  await store.deleteTeacher(teacher.id);
  clear(key);
}

// ---------------------------------------------------------------- the rest of the app

function withTimeout<T>(work: Promise<T>, ms = SIDE_TASK_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The account database took too long.')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * A teacher who applies from the job board while signed in gets that application
 * in their account, if it carries their own email or phone. Never throws: the
 * application matters more than the link.
 */
export async function linkJobBoardApplication(req: NextRequest, candidate: Candidate): Promise<void> {
  try {
    if (!req.cookies.get(TEACHER_COOKIE)?.value) return;
    const store = getTeacherStore();
    if (!store) return;
    await withTimeout((async () => {
      const teacher = await teacherFromRequest(req, store);
      if (!teacher) return;
      const sameEmail = !!teacher.email && normalizeEmail(candidate.email) === teacher.email;
      const samePhone = !!teacher.phone && phoneKey(candidate.phone) === teacher.phone;
      if (!sameEmail && !samePhone) return;
      await store.linkApplication({ teacher_id: teacher.id, candidate_id: candidate.id, school_id: candidate.school_id, source: 'job_board' });
    })());
  } catch (e) {
    console.error('[teacher-account] Could not link a job board application:', e instanceof Error ? e.message : 'unknown error');
  }
}

/**
 * How far the people moved off a school's lead list have got. `leads` must be
 * that school's own records. Stages come from the main database; only the
 * yes-or-no "has an account" comes from teacher accounts.
 */
export async function registrationsFor(schoolId: string, leads: Candidate[]): Promise<Registrations> {
  const moved = leads.filter((c) => c.school_id === schoolId && c.lead?.status === 'moved');
  const out: Registrations = { enabled: false, link_sent: moved.length, registered: 0, started: 0, completed: 0, accounts: 0, people: {} };

  let accounts = new Set<string>();
  try {
    const store = getTeacherStore();
    if (store) {
      if (moved.length) accounts = new Set(await withTimeout(store.linkedCandidateIds(schoolId, moved.map((c) => c.id))));
      out.enabled = true;
    }
  } catch (e) {
    console.error('[teacher-account] Could not read which candidates have accounts:', e instanceof Error ? e.message : 'unknown error');
  }

  for (const c of moved) {
    const p = progressOf(c);
    // Counts are cumulative: whoever finished also started and registered.
    if (p.registered || p.started) out.registered += 1;
    if (p.started) out.started += 1;
    if (p.completed) out.completed += 1;
    const account = accounts.has(c.id);
    if (account) out.accounts += 1;
    const stage: RegistrationStage = p.interview ? 'Interview booked' : p.completed ? 'Test completed' : p.started ? 'Test started' : p.registered ? 'Registered' : 'Link sent';
    out.people[c.id] = { stage, account };
  }
  return out;
}
