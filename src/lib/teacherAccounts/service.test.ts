/**
 * Teacher accounts through the real API routes, the real main database in a
 * throwaway folder and the in-memory account store. No network.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import type { Candidate } from '../types';
import type { TeacherStore } from './types';

type Mail = { to: string; subject: string; text: string };
const mails: Mail[] = [];
vi.mock('../emailClient', () => ({
  emailIsConfigured: () => true,
  sendEmail: async (m: Mail) => {
    mails.push(m);
    return { ok: true, id: 'mail' };
  },
}));

const pending: Promise<unknown>[] = [];
vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server');
  return { ...actual, after: (work: () => unknown) => void pending.push(Promise.resolve(work())) };
});
vi.mock('../ensurePack', () => ({ warmPack: async () => undefined }));
vi.mock('../testGate', () => ({ notifyIfNoTest: () => undefined }));
vi.mock('../assessmentInvite', () => ({ sendApplicationLinks: async () => undefined, sendAssessmentInvite: async () => ({ ok: false }) }));
vi.mock('../auth', async () => {
  const actual = await vi.importActual<typeof import('../auth')>('../auth');
  return { ...actual, getStaffContext: async () => null, assertSchoolActive: () => undefined, requireSchoolAccess: async (id: string) => ({ schoolId: id }) };
});
vi.mock('../screeningCallService', () => ({ ensureRetrySweeper: () => undefined, runLeadCampaigns: async () => 0, autoCallNewApplicant: async () => undefined, maxConcurrent: () => 1 }));

const cwd = process.cwd();
let tmp = '';
let db: (typeof import('../db'))['db'];
let store: TeacherStore;
let setStore: (s: TeacherStore | null | undefined) => void;
let memory: () => TeacherStore;
type Handler = (req: NextRequest) => Promise<Response>;
let api: Record<'getRoot' | 'del' | 'signup' | 'login' | 'logout' | 'link' | 'profile' | 'applications' | 'open' | 'verifySend' | 'verify' | 'forgot' | 'reset' | 'apply', Handler>;
let leadGet: (typeof import('../../app/api/lead-lists/[id]/route'))['GET'];
let tokens: typeof import('../session');

let schoolA = '';
const schoolB = 'school_other';
const PASSWORD = 'chalk-and-board-7';

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edc-teacher-'));
  process.chdir(tmp);
  vi.stubEnv('AUTH_SECRET', 'test-secret-for-teacher-accounts');
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  ({ db } = await import('../db'));
  expect(fs.realpathSync(process.cwd())).toBe(fs.realpathSync(tmp));
  const m = await import('./memoryStore');
  memory = () => m.memoryTeacherStore();
  ({ setTeacherStoreForTests: setStore } = await import('./store'));
  tokens = await import('../session');
  const root = await import('../../app/api/teacher-account/route');
  const verify = await import('../../app/api/teacher-account/verify-email/route');
  api = {
    getRoot: root.GET,
    del: root.DELETE,
    signup: (await import('../../app/api/teacher-account/signup/route')).POST,
    login: (await import('../../app/api/teacher-account/login/route')).POST,
    logout: (await import('../../app/api/teacher-account/logout/route')).POST,
    link: (await import('../../app/api/teacher-account/link/route')).POST,
    profile: (await import('../../app/api/teacher-account/profile/route')).PUT,
    applications: (await import('../../app/api/teacher-account/applications/route')).GET,
    open: (await import('../../app/api/teacher-account/applications/open/route')).POST,
    verifySend: verify.POST,
    verify: verify.GET,
    forgot: (await import('../../app/api/teacher-account/forgot/route')).POST,
    reset: (await import('../../app/api/teacher-account/reset/route')).POST,
    apply: (await import('../../app/api/candidates/route')).POST,
  };
  leadGet = (await import('../../app/api/lead-lists/[id]/route')).GET;
  schoolA = db.getSchools()[0].id;
  db.createSchool({ ...db.getSchools()[0], id: schoolB, name: 'Other School' });
});

afterAll(() => {
  setStore(undefined);
  vi.unstubAllEnvs();
  process.chdir(cwd);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left for the OS */ }
});

beforeEach(async () => {
  store = memory();
  setStore(store);
  mails.length = 0;
  pending.length = 0;
  (await import('../loginThrottle')).resetAllForTests();
});

// ---------------------------------------------------------------- helpers

let n = 0;
function candidate(over: Partial<Candidate> = {}): Candidate {
  n += 1;
  const now = new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString();
  return db.createCandidate({
    id: `cand_t${n}`, school_id: schoolA, name: `Teacher ${n}`, email: `teacher${n}@example.in`, phone: `+91 90000 ${String(10000 + n)}`,
    dob: '', qualification: 'M.Sc, B.Ed', experience_band: '2-4 years', prior_org: 'Old School', current_salary: '', expected_salary: '',
    expected_salary_monthly: 45000, current_location: 'Hyderabad', relocation_branches: [], languages: ['English'], notice_period: '1 month',
    applied_segment: 'Secondary (Grades 9-10)', applied_subject: 'Physics', target_branch_id: 'b', status: 'in_progress',
    current_stage_key: 'identity_verification', created_at: now, updated_at: now, ...over,
  } as Candidate);
}

const candidateCookie = (c: Pick<Candidate, 'id' | 'school_id'>) => `edcruiter_candidate=${tokens.createCandidateToken({ cid: c.id, school_id: c.school_id })}`;
const cookieFrom = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(';')[0];
const teacherCookie = (res: Response) => cookieFrom(res, 'edcruiter_teacher')!;

let ip = 0;
function call(handler: Handler, opts: { body?: unknown; cookies?: (string | undefined)[]; url?: string; method?: string; ip?: string } = {}) {
  ip += 1;
  return handler(new NextRequest(opts.url ?? 'http://localhost/api/teacher-account', {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: { 'x-forwarded-for': opts.ip ?? `10.0.${ip >> 8}.${ip & 255}`, cookie: (opts.cookies ?? []).filter(Boolean).join('; ') },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  }));
}

async function register(c: Candidate, extra: Record<string, unknown> = {}) {
  const res = await call(api.signup, { body: { password: PASSWORD, accept_terms: true, ...extra }, cookies: [candidateCookie(c)] });
  expect(res.status).toBe(200);
  const { account } = await res.json();
  return { cookie: teacherCookie(res), account };
}

const apps = async (cookie: string) => (await (await call(api.applications, { cookies: [cookie] })).json()).applications as { candidate_id: string; status: string; school_name: string }[];
const login = (identifier: string, password = PASSWORD) => call(api.login, { body: { identifier, password } });
const linkIn = (mail: Mail) => new URL(mail.text.match(/https?:\/\/\S+/)![0]);

async function resetTokenFor(identifier: string) {
  await call(api.forgot, { body: { identifier } });
  await Promise.all(pending);
  return linkIn(mails.at(-1)!).searchParams.get('token')!;
}

// ---------------------------------------------------------------- tests

describe('sign-up', () => {
  it('needs a candidate session: none, forged or for a record that is not there', async () => {
    const c = candidate();
    const body = { password: PASSWORD, accept_terms: true, email: 'x@example.in' };
    for (const cookies of [
      [],
      ['edcruiter_candidate=forged.token'],
      [candidateCookie({ id: c.id, school_id: schoolB })],
      [candidateCookie({ id: 'cand_missing', school_id: schoolA })],
    ]) {
      expect((await call(api.signup, { body, cookies })).status).toBe(403);
    }
    expect(await store.getTeacherByEmail(c.email)).toBeNull();
  });

  it('takes name, email and phone from the record, never from the browser', async () => {
    const c = candidate();
    const { account } = await register(c, { name: 'Someone Else', email: 'attacker@example.in', phone: '9999999999' });
    expect(account).toMatchObject({ name: c.name, email: c.email, phone: c.phone.replace(/\D/g, '').slice(-10), email_verified: false });
    expect(account.profile).toMatchObject({ location: 'Hyderabad', subjects: ['Physics'], current_employer: 'Old School', expected_salary_monthly: 45000 });
    expect(JSON.stringify(account)).not.toMatch(/scrypt|password/);
    const links = await store.listApplications(account.id);
    expect(links).toMatchObject([{ candidate_id: c.id, school_id: schoolA, source: 'invite' }]);
  });

  it('uses a typed email only when the record has no real one', async () => {
    const c = candidate({ email: 'lead123@noemail.local' });
    const { account } = await register(c, { email: 'Mine@Example.in' });
    expect(account.email).toBe('mine@example.in');
    expect(account.email_verified).toBe(false);
  });

  it('refuses without the terms, with a weak password, or when an account already exists', async () => {
    const c = candidate();
    const cookies = [candidateCookie(c)];
    expect((await call(api.signup, { body: { password: PASSWORD }, cookies })).status).toBe(400);
    expect((await call(api.signup, { body: { password: 'password123', accept_terms: true }, cookies })).status).toBe(400);
    await register(c);
    const again = await call(api.signup, { body: { password: PASSWORD, accept_terms: true }, cookies });
    expect(again.status).toBe(409);
    const samePhone = candidate({ school_id: schoolB, phone: c.phone });
    const res = await call(api.signup, { body: { password: PASSWORD, accept_terms: true }, cookies: [candidateCookie(samePhone)] });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/sign in/i);
  });

  it('stores the consent, and leaves no half-made account when it cannot', async () => {
    const consent = vi.spyOn(store, 'addConsent');
    const first = await register(candidate());
    expect(consent).toHaveBeenCalledWith({ teacher_id: first.account.id, kind: 'account_terms', version: '2026-11-30' });
    consent.mockRejectedValueOnce(new Error('down'));
    const c = candidate();
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const res = await call(api.signup, { body: { password: PASSWORD, accept_terms: true }, cookies: [candidateCookie(c)] });
    expect(res.status).toBe(500);
    expect(await store.getTeacherByEmail(c.email)).toBeNull();
  });
});

describe('claim', () => {
  it('shows only a little of the record, to whoever holds its link', async () => {
    const c = candidate();
    const read = async () => (await (await call(api.getRoot, { cookies: [candidateCookie(c)] })).json());
    expect(await read()).toMatchObject({ enabled: true, account: null, claim: { name: c.name, email: c.email, phone_last4: c.phone.slice(-4), linked: false, account_exists: false } });
    await register(c);
    expect((await read()).claim).toMatchObject({ linked: true, account_exists: true });
    expect((await (await call(api.getRoot)).json()).claim).toBeNull();
  });
});

describe('sign-in', () => {
  it('works with email or any spelling of the phone, and locks after too many wrong passwords', async () => {
    const c = candidate();
    await register(c);
    expect((await login(c.email.toUpperCase())).status).toBe(200);
    expect((await login(`0${c.phone.replace(/\D/g, '').slice(-10)}`)).status).toBe(200);
    const wrong = await login(c.email, 'not-the-password-1');
    const unknown = await login('nobody@example.in', 'not-the-password-1');
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    for (let i = 0; i < 9; i += 1) await login(c.email, 'not-the-password-1');
    expect((await login(c.email)).status).toBe(429);
  });

  it('limits sign-ins from one address', async () => {
    let last = 0;
    for (let i = 0; i < 31; i += 1) {
      last = (await call(api.login, { body: { identifier: '', password: '' }, ip: '203.0.113.9' })).status;
    }
    expect(last).toBe(429);
  });
});

describe('applications', () => {
  it('links only the application whose link is open, never another account’s', async () => {
    const mine = candidate();
    const theirs = candidate({ school_id: schoolB });
    const a = await register(mine);
    const b = await register(theirs);

    // A body naming someone else's record is ignored.
    const noSession = await call(api.link, { body: { candidate_id: theirs.id }, cookies: [a.cookie] });
    expect(noSession.status).toBe(400);
    const taken = await call(api.link, { body: {}, cookies: [a.cookie, candidateCookie(theirs)] });
    expect(await taken.json()).toEqual({ linked: false });
    expect((await apps(a.cookie)).map((x) => x.candidate_id)).toEqual([mine.id]);

    const second = candidate({ school_id: schoolB, email: mine.email });
    expect((await call(api.link, { body: {}, cookies: [candidateCookie(second)] })).status).toBe(401);
    expect(await (await call(api.link, { body: {}, cookies: [a.cookie, candidateCookie(second)] })).json()).toEqual({ linked: true });
    expect((await apps(a.cookie)).map((x) => x.candidate_id).sort()).toEqual([mine.id, second.id].sort());
    expect((await apps(b.cookie)).map((x) => x.candidate_id)).toEqual([theirs.id]);
  });

  it('opens only a linked application', async () => {
    const mine = candidate();
    const theirs = candidate();
    const a = await register(mine);
    await register(theirs);
    const refused = await call(api.open, { body: { candidate_id: theirs.id }, cookies: [a.cookie] });
    expect(refused.status).toBe(404);
    expect(cookieFrom(refused, 'edcruiter_candidate')).toBeUndefined();
    expect((await call(api.open, { body: { candidate_id: mine.id } })).status).toBe(401);
    const ok = await call(api.open, { body: { candidate_id: mine.id }, cookies: [a.cookie] });
    expect(await ok.json()).toEqual({ url: `/candidate/${mine.id}` });
    const token = cookieFrom(ok, 'edcruiter_candidate')!.split('=')[1];
    expect(tokens.readCandidateToken(token)).toMatchObject({ cid: mine.id, school_id: schoolA });
  });

  it('never returns scores, notes or reasons, and says Closed only once the person was told', async () => {
    const c = candidate({
      total_ai_score: 87, status: 'rejected', shortlist_status: 'rejected',
      rejected_by_school_at: '2026-11-02T00:00:00Z', rejected_by_school_reason: 'SECRET-REASON',
    });
    const a = await register(c);
    db.saveStageResult({ id: 'sr1', school_id: schoolA, candidate_id: c.id, stage_key: 'identity_verification', stage_name: 'Details', reviewer_notes: 'SECRET-NOTE', completed_at: '2026-11-02T00:00:00Z' } as never);
    const read = async () => {
      const text = await (await call(api.applications, { cookies: [a.cookie] })).text();
      const root = await (await call(api.getRoot, { cookies: [a.cookie, candidateCookie(c)] })).text();
      expect(text + root).not.toMatch(/SECRET|score|87|reason|notes|rejected|shortlist/i);
      return JSON.parse(text).applications[0];
    };
    const before = await read();
    expect(Object.keys(before).sort()).toEqual(['applied_on', 'candidate_id', 'post', 'school_name', 'status']);
    expect(before.status).toBe('In progress');
    db.updateCandidate(schoolA, c.id, { outcome_notified_at: '2026-11-03T00:00:00Z' });
    expect((await read()).status).toBe('Closed');
  });

  it('follows the stages: not started, completed, interview booked, withdrawn', async () => {
    const c = candidate({ interview_mode: 'ai' });
    const a = await register(c);
    const status = async () => (await apps(a.cookie))[0].status;
    expect(await status()).toBe('Not started');
    for (const key of ['identity_verification', 'hr_policy_briefing']) {
      db.saveStageResult({ id: `${c.id}_${key}`, school_id: schoolA, candidate_id: c.id, stage_key: key, stage_name: key, completed_at: 'x' } as never);
    }
    expect(await status()).toBe('In progress');
    db.updateCandidate(schoolA, c.id, { ai_interview: { status: 'completed' } as never });
    expect(await status()).toBe('Test completed');
    db.createScheduledInterview({ id: `iv_${c.id}`, school_id: schoolA, candidate_id: c.id, status: 'scheduled', scheduled_at: '2026-12-01T10:00:00Z' } as never);
    expect(await status()).toBe('Interview booked');
    db.updateCandidate(schoolA, c.id, { rejected_by_candidate_at: '2026-11-03T00:00:00Z' });
    expect(await status()).toBe('Closed');
  });
});

describe('profile', () => {
  it('saves only profile fields, for the signed-in teacher only', async () => {
    const a = await register(candidate());
    const b = await register(candidate());
    const put = (body: unknown, cookies = [a.cookie]) => call(api.profile, { body, cookies, method: 'PUT' });
    expect((await put({ about: 'x' }, [])).status).toBe(401);
    const res = await put({ teacher_id: b.account.id, about: 'I teach physics.', subjects: ['Physics', 'Physics', 5], password_hash: 'x', expected_salary_monthly: '50000' });
    const { profile } = await res.json();
    expect(profile).toMatchObject({ teacher_id: a.account.id, about: 'I teach physics.', subjects: ['Physics'], location: 'Hyderabad', expected_salary_monthly: 50000 });
    expect(profile.password_hash).toBeUndefined();
    expect((await store.getProfile(b.account.id))!.about).toBe('');
    expect((await put({ expected_salary_monthly: '5 LPA' })).status).toBe(400);
  });
});

describe('password reset', () => {
  it('answers the same for everyone and emails only accounts with an email', async () => {
    const phoneOnly = candidate({ email: '' });
    await register(phoneOnly);
    for (const identifier of ['nobody@example.in', phoneOnly.phone, '']) {
      const res = await call(api.forgot, { body: { identifier } });
      expect(await res.json()).toEqual({ ok: true });
    }
    await Promise.all(pending);
    expect(mails).toHaveLength(0);
  });

  it('never sends a reset link to an address typed at sign-up and not verified', async () => {
    const c = candidate({ email: '' });
    const typed = `typed-${c.id}@example.in`;
    expect((await call(api.signup, { cookies: [candidateCookie(c)], body: { password: 'a-good-secret-77', email: typed, accept_terms: true } })).status).toBe(200);
    await call(api.forgot, { body: { identifier: typed } });
    await Promise.all(pending);
    expect(mails.filter((m) => m.to === typed)).toHaveLength(0);
  });

  it('works once, and signs out the old sessions', async () => {
    const c = candidate();
    const a = await register(c);
    const token = await resetTokenFor(c.email);
    expect(mails.at(-1)!.to).toBe(c.email);
    const reset = (password: string, t = token) => call(api.reset, { body: { token: t, password } });
    expect((await reset('short')).status).toBe(400);
    expect((await reset('brand-new-secret-9')).status).toBe(200);
    expect((await reset('another-secret-10')).status).toBe(410);
    expect((await login(c.email)).status).toBe(401);
    expect((await login(c.email, 'brand-new-secret-9')).status).toBe(200);
    expect((await call(api.applications, { cookies: [a.cookie] })).status).toBe(401);
    expect((await reset('another-secret-10', `${token}x`)).status).toBe(410);
  });

  it('lets only one of two simultaneous uses through', async () => {
    const c = candidate();
    await register(c);
    const token = await resetTokenFor(c.email);
    const both = await Promise.all(['first-secret-99', 'second-secret-99'].map((password) => call(api.reset, { body: { token, password } })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
  });

  it('does not accept another kind of token', async () => {
    const a = await register(candidate());
    const session = a.cookie.split('=')[1];
    expect((await call(api.reset, { body: { token: session, password: 'brand-new-secret-9' } })).status).toBe(410);
    expect((await call(api.applications, { cookies: [`edcruiter_teacher=${candidateCookie(candidate()).split('=')[1]}`] })).status).toBe(401);
  });
});

describe('verifying the email', () => {
  const open = async (url: URL, cookie?: string) => {
    const res = await call(api.verify, { url: `http://localhost${url.pathname}${url.search}`, cookies: [cookie] });
    return new URL(res.headers.get('location')!).search;
  };

  it('links the records carrying that exact email, but not leads or other people', async () => {
    const c = candidate();
    const elsewhere = candidate({ school_id: schoolB, email: c.email.toUpperCase() });
    const lead = candidate({ email: c.email, lead: { list_id: 'l', status: 'set_aside', updated_at: 'x' } });
    const other = candidate({ phone: c.phone });
    const a = await register(c);
    expect(await (await call(api.verifySend, { body: {}, cookies: [a.cookie] })).json()).toEqual({ sent: true });
    const url = linkIn(mails.at(-1)!);
    expect(await apps(a.cookie)).toHaveLength(1);
    expect(await open(url, a.cookie)).toBe('?verified=1');
    const ids = (await apps(a.cookie)).map((x) => x.candidate_id);
    expect(ids.sort()).toEqual([c.id, elsewhere.id].sort());
    expect(ids).not.toContain(lead.id);
    expect(ids).not.toContain(other.id);
    expect((await store.listApplications(a.account.id)).find((l) => l.candidate_id === elsewhere.id)!.source).toBe('email_match');
  });

  it('changes nothing unless the browser is signed in to that account', async () => {
    // Someone puts another person's address on their own account; that person taps the email.
    const victimElsewhere = candidate({ email: 'victim@example.in', school_id: schoolB });
    const attacker = await register(candidate({ email: '' }), { email: 'victim@example.in' });
    await call(api.verifySend, { body: {}, cookies: [attacker.cookie] });
    const url = linkIn(mails.at(-1)!);
    const bystander = await register(candidate());
    expect(await open(url)).toBe('?verified=signin');
    expect(await open(url, bystander.cookie)).toBe('?verified=signin');
    expect((await apps(attacker.cookie)).map((x) => x.candidate_id)).not.toContain(victimElsewhere.id);
    expect((await store.getTeacherById(attacker.account.id))!.email_verified_at).toBeNull();
    url.searchParams.set('token', 'rubbish');
    expect(await open(url, attacker.cookie)).toBe('?verified=0');
  });
});

describe('job board', () => {
  const apply = (cookie: string | undefined, over: Record<string, unknown>) =>
    call(api.apply, {
      url: 'http://localhost/api/candidates',
      cookies: [cookie],
      body: { school_id: schoolB, name: 'Applicant', email: 'new@example.in', phone: '9111111111', applied_subject: 'Physics', applied_segment: 'Secondary', ...over },
    });

  it('links only an application carrying the signed-in teacher’s own email or phone', async () => {
    const c = candidate();
    const a = await register(c);
    const byEmail = (await (await apply(a.cookie, { email: c.email.toUpperCase() })).json()).candidate;
    const byPhone = (await (await apply(a.cookie, { phone: c.phone })).json()).candidate;
    const friend = (await (await apply(a.cookie, {})).json()).candidate;
    const signedOut = (await (await apply(undefined, { email: c.email })).json()).candidate;
    const links = await store.listApplications(a.account.id);
    expect(links.filter((l) => l.source === 'job_board').map((l) => l.candidate_id).sort()).toEqual([byEmail.id, byPhone.id].sort());
    expect(links.map((l) => l.candidate_id)).not.toContain(friend.id);
    expect(links.map((l) => l.candidate_id)).not.toContain(signedOut.id);
  });

  it('never fails the application when the account database does', async () => {
    const c = candidate();
    const a = await register(c);
    vi.spyOn(store, 'getTeacherById').mockRejectedValue(new Error('down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await apply(a.cookie, { email: c.email })).status).toBe(201);
    log.mockRestore();
  });
});

describe('leaving', () => {
  it('sign-out clears the sign-in and this teacher’s open application, not someone else’s', async () => {
    const c = candidate();
    const a = await register(c);
    const mine = await call(api.logout, { body: {}, cookies: [a.cookie, candidateCookie(c)] });
    expect(cookieFrom(mine, 'edcruiter_teacher')).toBe('edcruiter_teacher=');
    expect(cookieFrom(mine, 'edcruiter_candidate')).toBe('edcruiter_candidate=');
    const other = await call(api.logout, { body: {}, cookies: [a.cookie, candidateCookie(candidate())] });
    expect(cookieFrom(other, 'edcruiter_candidate')).toBeUndefined();
  });

  it('deletes the account only with the password, and keeps the school’s record', async () => {
    const c = candidate();
    const a = await register(c);
    const del = (password: string) => call(api.del, { body: { password }, cookies: [a.cookie], method: 'DELETE' });
    expect((await del('wrong-password-1')).status).toBe(403);
    expect((await del(PASSWORD)).status).toBe(200);
    expect(await store.getTeacherById(a.account.id)).toBeNull();
    expect(db.getCandidateById(schoolA, c.id)).toBeDefined();
    expect((await call(api.applications, { cookies: [a.cookie] })).status).toBe(401);
  });
});

describe('a school’s registration tracking', () => {
  const moved = (over: Partial<Candidate> = {}) => candidate({ lead: { list_id: 'll_reg', status: 'moved', updated_at: 'x' }, ...over });
  const read = async () => {
    const res = await leadGet(new NextRequest(`http://localhost/api/lead-lists/ll_reg?school_id=${schoolA}`), { params: Promise.resolve({ id: 'll_reg' }) });
    expect(res.status).toBe(200);
    return (await res.json()).registrations;
  };

  it('counts cumulatively, and still works when accounts are off or failing', async () => {
    const now = new Date().toISOString();
    db.addLeadList({ id: 'll_reg', school_id: schoolA, name: 'Reg', created_by: 'HR', created_at: now, updated_at: now, status: 'done', on_good_fit: 'move' });
    const sent = moved();
    const registered = moved({ dob: '1990-01-01' });
    const done = moved({ interview_mode: 'ai', ai_interview: { status: 'completed' } as never });
    for (const key of ['identity_verification', 'hr_policy_briefing']) {
      db.saveStageResult({ id: `${done.id}_${key}`, school_id: schoolA, candidate_id: done.id, stage_key: key, stage_name: key, completed_at: now } as never);
    }
    candidate({ lead: { list_id: 'll_reg', status: 'waiting', updated_at: 'x' } });
    await register(sent);

    expect(await read()).toEqual({
      enabled: true, link_sent: 3, registered: 2, started: 1, completed: 1, accounts: 1,
      people: {
        [sent.id]: { stage: 'Link sent', account: true },
        [registered.id]: { stage: 'Registered', account: false },
        [done.id]: { stage: 'Test completed', account: false },
      },
    });

    setStore(null);
    expect(await read()).toMatchObject({ enabled: false, registered: 2, completed: 1, accounts: 0 });

    setStore(store);
    vi.spyOn(store, 'linkedCandidateIds').mockRejectedValueOnce(new Error('down'));
    const log = vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    expect(await read()).toMatchObject({ enabled: false, link_sent: 3, accounts: 0 });
    log.mockRestore();
  });
});

describe('feature off', () => {
  it('says so on the account page and refuses everything else', async () => {
    setStore(null);
    expect(await (await call(api.getRoot)).json()).toEqual({ enabled: false });
    const c = candidate();
    for (const handler of [api.signup, api.login, api.logout, api.link, api.forgot, api.reset, api.open, api.verifySend]) {
      expect((await call(handler, { body: {}, cookies: [candidateCookie(c)] })).status).toBe(503);
    }
    for (const handler of [api.applications, api.verify]) expect((await call(handler)).status).toBe(503);
    expect((await call(api.profile, { body: {}, method: 'PUT' })).status).toBe(503);
    expect((await call(api.del, { body: {}, method: 'DELETE' })).status).toBe(503);
  });
});
