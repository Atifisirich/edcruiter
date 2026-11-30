/**
 * The teacher account stores: the memory store for real (in a temp folder when
 * it writes), the Supabase store against a stubbed fetch. No network.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { memoryTeacherStore } from './memoryStore';
import { getTeacherStore, setTeacherStoreForTests } from './store';
import { supabaseTeacherStore } from './supabaseStore';
import { DuplicateTeacherError, type NewTeacher, type TeacherProfile } from './types';

const cwd = process.cwd();
let tmp = '';

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edc-teachers-'));
  process.chdir(tmp);
});
afterAll(() => {
  process.chdir(cwd);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left for the OS */ }
});
afterEach(() => {
  setTeacherStoreForTests(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const asha: NewTeacher = { name: 'Asha Rao', email: 'asha@example.com', phone: '9000000001', password_hash: 'hash-a' };
const bala: NewTeacher = { name: 'Bala Kumar', email: 'bala@example.com', phone: '9000000002', password_hash: 'hash-b' };

const profileFor = (teacher_id: string): TeacherProfile => ({
  teacher_id,
  location: 'Hyderabad',
  subjects: ['Maths'],
  grades: ['9', '10'],
  boards: ['CBSE'],
  languages: ['English'],
  qualification: 'B.Ed',
  experience_band: '3-5 years',
  current_employer: '',
  expected_salary_monthly: 35000,
  notice_period: '1 month',
  about: '',
  updated_at: '2026-11-30T10:00:00.000Z',
});

describe('memory store: accounts', () => {
  it('creates a teacher and finds them by id, email and phone', async () => {
    const store = memoryTeacherStore();
    const t = await store.createTeacher({ ...asha, email: '  Asha@Example.COM ', phone: '+91 90000 00001' });
    expect(t).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', phone: '9000000001', email_verified_at: null, last_login_at: null });
    expect(t.id).toBeTruthy();
    expect(Date.parse(t.created_at)).not.toBeNaN();
    expect(await store.getTeacherById(t.id)).toEqual(t);
    expect(await store.getTeacherByEmail('ASHA@example.com')).toEqual(t);
    expect(await store.getTeacherByPhone('090000 00001')).toEqual(t);
    expect(await store.getTeacherById('nobody')).toBeNull();
    expect(await store.getTeacherByEmail('')).toBeNull();
    expect(await store.getTeacherByPhone('12')).toBeNull();
  });

  it('keeps a verified time given at creation', async () => {
    const store = memoryTeacherStore();
    const at = '2026-11-30T09:00:00.000Z';
    expect((await store.createTeacher({ ...asha, email_verified_at: at })).email_verified_at).toBe(at);
  });

  it('refuses a second account with the same email or phone', async () => {
    const store = memoryTeacherStore();
    await store.createTeacher(asha);
    await expect(store.createTeacher({ ...bala, email: 'Asha@example.com' })).rejects.toMatchObject({ name: 'DuplicateTeacherError', field: 'email' });
    await expect(store.createTeacher({ ...bala, phone: '+91 9000000001' })).rejects.toMatchObject({ field: 'phone' });
    await expect(store.createTeacher({ ...bala, phone: '9000000001' })).rejects.toBeInstanceOf(DuplicateTeacherError);
  });

  it('lets many teachers have no email, or no phone', async () => {
    const store = memoryTeacherStore();
    await store.createTeacher({ ...asha, email: null });
    await store.createTeacher({ ...bala, email: '' });
    await store.createTeacher({ ...asha, email: 'c@example.com', phone: null });
    await expect(store.createTeacher({ ...bala, email: 'd@example.com', phone: null })).resolves.toMatchObject({ phone: null });
  });

  it('updates, and guards email and phone against other accounts only', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    const b = await store.createTeacher(bala);
    await expect(store.updateTeacher(b.id, { email: 'ASHA@example.com', name: 'Changed' })).rejects.toMatchObject({ field: 'email' });
    await expect(store.updateTeacher(b.id, { phone: asha.phone })).rejects.toMatchObject({ field: 'phone' });
    expect((await store.getTeacherById(b.id))?.name).toBe('Bala Kumar');

    const at = '2026-11-30T11:00:00.000Z';
    const updated = await store.updateTeacher(a.id, { email: 'Asha@Example.com', password_hash: 'new', email_verified_at: at, last_login_at: at });
    expect(updated).toMatchObject({ id: a.id, email: 'asha@example.com', password_hash: 'new', email_verified_at: at, last_login_at: at });
    expect(await store.updateTeacher(a.id, { email_verified_at: null, name: undefined })).toMatchObject({ name: 'Asha Rao', email_verified_at: null });
    expect(await store.updateTeacher('nobody', { name: 'X' })).toBeNull();
  });

  it('ignores fields an update may not change', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    const sneaky = { name: 'New', id: 'other', created_at: 'never' } as { name: string };
    expect(await store.updateTeacher(a.id, sneaky)).toMatchObject({ id: a.id, created_at: a.created_at, name: 'New' });
  });

  it('hands out copies', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    a.name = 'Mutated';
    (await store.getTeacherById(a.id))!.password_hash = 'x';
    expect(await store.getTeacherById(a.id)).toMatchObject({ name: 'Asha Rao', password_hash: 'hash-a' });
    const p = await store.saveProfile(profileFor(a.id));
    p.subjects.push('Physics');
    expect((await store.getProfile(a.id))?.subjects).toEqual(['Maths']);
  });
});

describe('memory store: profiles, applications, consents', () => {
  it('saves and replaces a profile', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    expect(await store.getProfile(a.id)).toBeNull();
    expect(await store.saveProfile(profileFor(a.id))).toEqual(profileFor(a.id));
    await store.saveProfile({ ...profileFor(a.id), location: 'Pune', expected_salary_monthly: null });
    expect(await store.getProfile(a.id)).toMatchObject({ location: 'Pune', expected_salary_monthly: null });
    await expect(store.saveProfile(profileFor('nobody'))).rejects.toThrow();
  });

  it('links each application to one account only', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    const b = await store.createTeacher(bala);
    const link = { teacher_id: a.id, candidate_id: 'c1', school_id: 's1', source: 'invite' as const };
    expect(await store.linkApplication(link)).toBe(true);
    expect(await store.linkApplication({ ...link, source: 'email_match' })).toBe(true);
    expect(await store.linkApplication({ ...link, teacher_id: b.id })).toBe(false);
    const mine = await store.listApplications(a.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject(link);
    expect(Date.parse(mine[0].linked_at)).not.toBeNaN();
    expect(await store.listApplications(b.id)).toEqual([]);
    await expect(store.linkApplication({ ...link, candidate_id: 'c9', teacher_id: 'nobody' })).rejects.toThrow();
  });

  it('says which candidates at this school have an account, and nothing about other schools', async () => {
    const store = memoryTeacherStore();
    const a = await store.createTeacher(asha);
    await store.linkApplication({ teacher_id: a.id, candidate_id: 'c1', school_id: 's1', source: 'invite' });
    await store.linkApplication({ teacher_id: a.id, candidate_id: 'c2', school_id: 's2', source: 'job_board' });
    expect(await store.linkedCandidateIds('s1', ['c1', 'c2', 'c3', 'c1'])).toEqual(['c1']);
    expect(await store.linkedCandidateIds('s1', [])).toEqual([]);
  });

  it('records a consent once per version, and removes everything with the account', async () => {
    const file = path.join(tmp, 'delete', 'accounts.json');
    const store = memoryTeacherStore(file);
    const a = await store.createTeacher(asha);
    const b = await store.createTeacher(bala);
    for (const id of [a.id, b.id]) {
      await store.saveProfile(profileFor(id));
      await store.addConsent({ teacher_id: id, kind: 'account_terms', version: '2026-11-30' });
      await store.linkApplication({ teacher_id: id, candidate_id: `c-${id}`, school_id: 's1', source: 'invite' });
    }
    await store.addConsent({ teacher_id: a.id, kind: 'account_terms', version: '2026-11-30' });
    expect(JSON.parse(fs.readFileSync(file, 'utf-8')).consents).toHaveLength(2);
    await expect(store.addConsent({ teacher_id: 'nobody', kind: 'account_terms', version: '1' })).rejects.toThrow();

    await store.deleteTeacher(a.id);
    expect(await store.getTeacherById(a.id)).toBeNull();
    expect(await store.getProfile(a.id)).toBeNull();
    expect(await store.listApplications(a.id)).toEqual([]);
    const saved = fs.readFileSync(file, 'utf-8');
    expect(saved).not.toContain(a.id);
    expect(saved).toContain(b.id);
    // The email, phone and application are free again.
    const again = await store.createTeacher(asha);
    expect(await store.linkApplication({ teacher_id: again.id, candidate_id: `c-${a.id}`, school_id: 's1', source: 'invite' })).toBe(true);
    await store.deleteTeacher('nobody');
  });
});

describe('memory store: the file', () => {
  it('persists, and two copies over one file see each other', async () => {
    const file = path.join(tmp, 'persist', 'accounts.json');
    const one = memoryTeacherStore(file);
    const two = memoryTeacherStore(file);
    const a = await one.createTeacher(asha);
    await expect(two.createTeacher(asha)).rejects.toBeInstanceOf(DuplicateTeacherError);
    await two.createTeacher(bala);
    expect(await one.getTeacherByEmail('bala@example.com')).not.toBeNull();
    expect(await memoryTeacherStore(file).getTeacherById(a.id)).toEqual(a);
    expect(fs.readdirSync(path.dirname(file))).toEqual(['accounts.json']);
  });

  it('sets an unreadable file aside instead of overwriting it', async () => {
    const dir = path.join(tmp, 'broken');
    fs.mkdirSync(dir);
    const file = path.join(dir, 'accounts.json');
    fs.writeFileSync(file, '{ not json');
    await memoryTeacherStore(file).createTeacher(asha);
    const aside = fs.readdirSync(dir).find((f) => f.includes('unreadable'))!;
    expect(fs.readFileSync(path.join(dir, aside), 'utf-8')).toBe('{ not json');
  });
});

describe('getTeacherStore', () => {
  const noSupabase = () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  };

  it('uses the local file outside production', async () => {
    noSupabase();
    const store = getTeacherStore()!;
    expect(getTeacherStore()).toBe(store);
    await store.createTeacher(asha);
    expect(fs.existsSync(path.join(tmp, 'data', 'teacher-accounts.dev.json'))).toBe(true);
  });

  it('is off in production without both Supabase settings', () => {
    noSupabase();
    vi.stubEnv('NODE_ENV', 'production');
    expect(getTeacherStore()).toBeNull();
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.test');
    expect(getTeacherStore()).toBeNull();
  });

  it('uses Supabase when both are set', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
    const fetchStub = vi.fn(async () => new Response('[]'));
    vi.stubGlobal('fetch', fetchStub);
    expect(await getTeacherStore()!.getTeacherById('t1')).toBeNull();
    expect(fetchStub).toHaveBeenCalledOnce();
  });

  it('can be replaced for tests and put back', () => {
    noSupabase();
    const fake = memoryTeacherStore();
    setTeacherStoreForTests(fake);
    expect(getTeacherStore()).toBe(fake);
    setTeacherStoreForTests(null);
    expect(getTeacherStore()).toBeNull();
    setTeacherStoreForTests(undefined);
    expect(getTeacherStore()).not.toBeNull();
  });
});

type Call = { method: string; table: string; query: Record<string, string>; headers: Record<string, string>; body: unknown; init: RequestInit };

/** A store whose fetch answers from `replies` in order and records what was asked. */
function stubbed(...replies: { status?: number; body?: unknown }[]) {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://example.supabase.test');
    expect(url.pathname.startsWith('/rest/v1/')).toBe(true);
    calls.push({
      method: init.method!,
      table: url.pathname.slice('/rest/v1/'.length),
      query: Object.fromEntries(url.searchParams),
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
      init,
    });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    const text = reply.body === undefined ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200 });
  });
  return { calls, store: supabaseTeacherStore('https://example.supabase.test/', 'test-key', fetchStub) };
}

const row = {
  id: 't1',
  name: 'Asha Rao',
  email: 'asha@example.com',
  phone: '9000000001',
  password_hash: 'hash-a',
  email_verified_at: null,
  created_at: '2026-11-30T10:00:00.123456+00:00',
  last_login_at: null,
};
const teacher = { ...row, created_at: '2026-11-30T10:00:00.123Z' };

const violation = (constraint: string) => ({
  status: 409,
  body: { code: '23505', message: `duplicate key value violates unique constraint "${constraint}"`, details: 'Key (x)=(secret@example.com) already exists.' },
});

describe('supabase store: requests', () => {
  it('creates a teacher', async () => {
    const { calls, store } = stubbed({ status: 201, body: [row] });
    expect(await store.createTeacher({ ...asha, email: ' ASHA@example.com', phone: '+91 90000 00001' })).toEqual(teacher);
    expect(calls[0]).toMatchObject({ method: 'POST', table: 'teachers', query: {} });
    expect(calls[0].headers).toEqual({ apikey: 'test-key', Authorization: 'Bearer test-key', 'Content-Type': 'application/json', Prefer: 'return=representation' });
    expect(calls[0].body).toEqual({ ...asha, email_verified_at: null });
    expect(calls[0].init.cache).toBe('no-store');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it('finds by id, email and phone, and asks nothing for an empty value', async () => {
    const { calls, store } = stubbed({ body: [row] }, { body: [row] }, { body: [] });
    expect(await store.getTeacherById('t1')).toEqual(teacher);
    expect(await store.getTeacherByEmail('A+b&c@Example.com')).toEqual(teacher);
    expect(await store.getTeacherByPhone('+91 90000 00001')).toBeNull();
    expect(await store.getTeacherByEmail(' ')).toBeNull();
    expect(await store.getTeacherByPhone('123')).toBeNull();
    expect(calls.map((c) => c.query)).toEqual([
      { select: '*', id: 'eq.t1', limit: '1' },
      { select: '*', email: 'eq.a+b&c@example.com', limit: '1' },
      { select: '*', phone: 'eq.9000000001', limit: '1' },
    ]);
    expect(calls[0]).toMatchObject({ method: 'GET', body: undefined });
    expect(calls[0].headers['Content-Type']).toBeUndefined();
  });

  it('updates only the allowed fields', async () => {
    const { calls, store } = stubbed({ body: [row] }, { body: [] }, { body: [row] });
    await store.updateTeacher('t1', { email: 'New@Example.com', email_verified_at: null, id: 'zzz' } as { email: string });
    expect(calls[0]).toMatchObject({ method: 'PATCH', table: 'teachers', query: { id: 'eq.t1' } });
    expect(calls[0].body).toEqual({ email: 'new@example.com', email_verified_at: null });
    expect(await store.updateTeacher('gone', { name: 'X' })).toBeNull();
    expect(await store.updateTeacher('t1', {})).toEqual(teacher);
    expect(calls[2].method).toBe('GET');
  });

  it('deletes the account', async () => {
    const { calls, store } = stubbed({ status: 204 });
    await store.deleteTeacher('t1');
    expect(calls[0]).toMatchObject({ method: 'DELETE', table: 'teachers', query: { id: 'eq.t1' } });
  });

  it('reads and upserts the profile', async () => {
    const stored = { ...profileFor('t1'), updated_at: '2026-11-30T10:00:00+00:00' };
    const { calls, store } = stubbed({ body: [] }, { status: 201, body: [stored] }, { body: [stored] });
    expect(await store.getProfile('t1')).toBeNull();
    expect(await store.saveProfile({ ...profileFor('t1'), extra: 'no' } as TeacherProfile)).toEqual(profileFor('t1'));
    expect(await store.getProfile('t1')).toEqual(profileFor('t1'));
    expect(calls[1]).toMatchObject({ method: 'POST', table: 'teacher_profiles', query: { on_conflict: 'teacher_id' } });
    expect(calls[1].headers.Prefer).toBe('resolution=merge-duplicates,return=representation');
    expect(calls[1].body).toEqual(profileFor('t1'));
  });

  it('links and lists applications', async () => {
    const link = { teacher_id: 't1', candidate_id: 'c1', school_id: 's1', source: 'invite' as const };
    const { calls, store } = stubbed({ status: 201 }, { body: [{ ...link, linked_at: '2026-11-30T10:00:00+00:00' }] });
    expect(await store.linkApplication(link)).toBe(true);
    expect(calls[0]).toMatchObject({ method: 'POST', table: 'teacher_applications' });
    expect(calls[0].body).toEqual(link);
    expect(await store.listApplications('t1')).toEqual([{ ...link, linked_at: '2026-11-30T10:00:00.000Z' }]);
    expect(calls[1].query).toEqual({ select: '*', teacher_id: 'eq.t1', order: 'linked_at.asc' });
  });

  it('asks about candidates within one school, quoted and in batches', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `c${i}`);
    const { calls, store } = stubbed({ body: [{ candidate_id: 'c1' }] }, { body: [{ candidate_id: 'c120' }] }, { body: [] });
    expect(await store.linkedCandidateIds('s1', [...ids, 'c1'])).toEqual(['c1', 'c120']);
    expect(calls).toHaveLength(2);
    expect(calls[0].query).toMatchObject({ select: 'candidate_id', school_id: 'eq.s1' });
    expect(calls[1].query.candidate_id.split(',')).toHaveLength(50);
    await store.linkedCandidateIds('s1', ['a,b)', 'q"\\']);
    expect(calls[2].query.candidate_id).toBe('in.("a,b)","q\\"\\\\")');
    expect(await store.linkedCandidateIds('s1', [])).toEqual([]);
    expect(calls).toHaveLength(3);
  });

  it('adds a consent, ignoring a repeat', async () => {
    const { calls, store } = stubbed({ status: 201 });
    await store.addConsent({ teacher_id: 't1', kind: 'account_terms', version: '2026-11-30' });
    expect(calls[0]).toMatchObject({ method: 'POST', table: 'teacher_consents', query: { on_conflict: 'teacher_id,kind,version' } });
    expect(calls[0].headers.Prefer).toBe('resolution=ignore-duplicates,return=minimal');
    expect(calls[0].body).toEqual({ teacher_id: 't1', kind: 'account_terms', version: '2026-11-30' });
  });
});

describe('supabase store: errors', () => {
  it('turns unique violations into DuplicateTeacherError', async () => {
    const { store } = stubbed(violation('teachers_email_key'), violation('teachers_phone_key'), violation('teachers_email_key'), violation('teachers_phone_key'));
    await expect(store.createTeacher(asha)).rejects.toBeInstanceOf(DuplicateTeacherError);
    await expect(store.createTeacher(asha)).rejects.toMatchObject({ name: 'DuplicateTeacherError', field: 'phone' });
    await expect(store.updateTeacher('t1', { email: 'x@example.com' })).rejects.toMatchObject({ field: 'email' });
    await expect(store.updateTeacher('t1', { phone: '9000000002' })).rejects.toMatchObject({ field: 'phone' });
  });

  it('does not call another unique violation a duplicate account, or repeat row values', async () => {
    const { store } = stubbed(violation('teachers_pkey'));
    const error = await store.createTeacher(asha).catch((e: Error) => e);
    expect(error).not.toBeInstanceOf(DuplicateTeacherError);
    expect((error as Error).message).toContain('23505');
    expect((error as Error).message).not.toContain('secret@example.com');
  });

  it('answers a taken application by who holds it', async () => {
    const link = { teacher_id: 't1', candidate_id: 'c1', school_id: 's1', source: 'invite' as const };
    const taken = violation('teacher_applications_pkey');
    const { calls, store } = stubbed(taken, { body: [{ teacher_id: 't1' }] }, taken, { body: [{ teacher_id: 't2' }] }, taken, { body: [] });
    expect(await store.linkApplication(link)).toBe(true);
    expect(await store.linkApplication(link)).toBe(false);
    expect(await store.linkApplication(link)).toBe(false);
    expect(calls[1].query).toEqual({ select: 'teacher_id', candidate_id: 'eq.c1', limit: '1' });
  });

  it('throws on any other failure, including a reply that is not JSON', async () => {
    const { store } = stubbed(
      { status: 409, body: { code: '23503', message: 'violates foreign key constraint' } },
      { status: 502, body: '<html>Bad gateway</html>' },
      { status: 401, body: { message: 'Invalid API key' } },
    );
    await expect(store.linkApplication({ teacher_id: 'x', candidate_id: 'c', school_id: 's', source: 'invite' })).rejects.toThrow('23503');
    await expect(store.getTeacherById('t1')).rejects.toThrow('502');
    await expect(store.createTeacher(asha)).rejects.toThrow('Invalid API key');
  });

  it('passes a network failure through', async () => {
    const store = supabaseTeacherStore('https://example.supabase.test', 'test-key', async () => { throw new TypeError('fetch failed'); });
    await expect(store.getProfile('t1')).rejects.toThrow('fetch failed');
  });
});
