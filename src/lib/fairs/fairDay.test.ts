import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { School } from '../types';
import type { TeacherStore } from '../teacherAccounts/types';
import type { Fair, FairStore } from './types';
import { csvCell, tally, toCsv } from './report';
import { qrMatrix, qrSvg } from './qr';

const NOW = new Date('2027-02-06T05:00:00Z');

describe('qr code', () => {
  it('makes a square of the right size and refuses long text', () => {
    expect(qrMatrix('ABCD2345').length).toBe(21);
    expect(qrMatrix('x'.repeat(42)).length).toBe(29);
    expect(() => qrMatrix('x'.repeat(43))).toThrow();
    // Finder squares sit in three corners.
    const m = qrMatrix('ABCD2345');
    expect([m[0][0], m[0][20], m[20][0], m[20][20]]).toEqual([true, true, true, false]);
    expect(qrSvg('ABCD2345')).toContain('<svg');
  });
});

describe('after-fair numbers', () => {
  it('counts teachers once and decisions per application', () => {
    const t = tally([
      { teacher_id: 'a', decision: 'shortlisted', checked_in: true, interviewed: true, moved: true },
      { teacher_id: 'a', decision: 'maybe', checked_in: true, interviewed: true, moved: false },
      { teacher_id: 'b', decision: 'new', checked_in: false, interviewed: false, moved: false },
    ]);
    expect(t).toMatchObject({ teachers: 2, applications: 3, checked_in: 1, interviewed: 1, shortlisted: 1, maybe: 1, not_decided: 1, moved_to_candidates: 1 });
  });

  it('writes safe spreadsheet cells', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(toCsv(['A', 'B'], [[1, 'x']])).toBe('A,B\r\n1,x\r\n');
  });
});

describe('fair day: check-in, follow-up and reports', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('../db').db;
  let svc: typeof import('./service');
  let checkin: typeof import('./checkin');
  let followup: typeof import('./followup');
  let reports: typeof import('./reports');
  let live: typeof import('./live');
  let store: FairStore;
  let teachers: TeacherStore;
  let asha = '';
  let ravi = '';
  let fair: Fair;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairday-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('../db'));
    svc = await import('./service');
    checkin = await import('./checkin');
    followup = await import('./followup');
    reports = await import('./reports');
    live = await import('./live');
    const rules = await import('./rules');
    store = (await import('./store')).memoryFairStore();
    teachers = (await import('../teacherAccounts/memoryStore')).memoryTeacherStore();
    db.createSchool({ id: 's_a', name: 'School A', code: 'a', status: 'onboarding', branches: [], subjects: ['Maths'], primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as unknown as School);
    const teacher = async (name: string, phone: string) => {
      const t = await teachers.createTeacher({ name, email: `${name}@x.in`, phone, password_hash: 'x' });
      await teachers.saveProfile({
        teacher_id: t.id, location: 'Hyderabad', subjects: ['Maths'], grades: [], boards: [], languages: [], qualification: 'B.Ed',
        experience_band: '', current_employer: '', expected_salary_monthly: null, notice_period: '', about: '', updated_at: NOW.toISOString(),
      });
      return t.id;
    };
    asha = await teacher('asha', '9000000001');
    ravi = await teacher('ravi', '9000000002');
    fair = await svc.createFair(store, { name: 'Day Fair', starts_on: '2027-02-06', ends_on: '2027-02-07', packages: rules.DEFAULT_PACKAGES, status: 'open' }, NOW);
    fair = await svc.updateFair(store, fair.id, { status: 'open' });
    await svc.giveBooth(store, fair, 's_a', 'starter', NOW);
    await svc.saveBooth(store, fair, 's_a', { vacancies: [{ title: 'Maths teacher' }], room_links: ['https://meet.google.com/abc-defg-hij'] });
    for (const t of [asha, ravi]) {
      await svc.register(store, fair, t, { consent: true, whatsapp_ok: false }, NOW);
      await svc.apply(store, teachers, fair, t, 'booth_day-fair_s_a', (await store.get('booth', 'booth_day-fair_s_a'))!.vacancies[0].id, NOW);
    }
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('gives each teacher one code and checks them in once', async () => {
    const pass = await checkin.passOf(store, fair, asha);
    expect(pass.code).toMatch(/^[A-Z2-9]{8}$/);
    expect((await checkin.passOf(store, fair, asha)).code).toBe(pass.code);
    await expect(checkin.checkIn(store, teachers, fair, 'zzzzzzzz')).rejects.toThrow('No teacher');
    await expect(checkin.checkIn(store, teachers, fair, 'ab')).rejects.toThrow('code');
    const first = await checkin.checkIn(store, teachers, fair, ` ${pass.code.toLowerCase().slice(0, 4)}-${pass.code.slice(4)} `, NOW);
    expect([first.name, first.already]).toEqual(['asha', false]);
    expect((await checkin.checkIn(store, teachers, fair, pass.code, NOW)).already).toBe(true);
    expect(await checkin.checkinDesk(store, teachers, fair)).toMatchObject({ registered: 2, checked_in: 1 });
    const view = await svc.schoolView(store, teachers, fair, 's_a', NOW);
    expect(view.applicants.map((a) => [a.name, a.checked_in])).toEqual([['asha', true], ['ravi', false]]);
  });

  it('numbers the queue and marks a finished teacher as interviewed', async () => {
    const live1 = new Date('2027-02-06T05:30:00Z');
    await store.update('booth', 'booth_day-fair_s_a', { desk_open: true });
    await live.joinQueue(store, fair, ravi, 'booth_day-fair_s_a', live1);
    await live.joinQueue(store, fair, asha, 'booth_day-fair_s_a', new Date(live1.getTime() + 1000));
    const desk = await live.schoolLive(store, teachers, fair, 's_a', live1);
    expect(desk.queue.map((q) => [q.name, q.ticket])).toEqual([['ravi', 1], ['asha', 2]]);
    const called = await live.callNext(store, fair, 's_a', 0, live1);
    await live.finishQueueEntry(store, 's_a', called!.id, live1);
    const view = await svc.schoolView(store, teachers, fair, 's_a', NOW);
    expect(view.stats.interviewed).toBe(1);
    expect(view.applicants.find((a) => a.name === 'ravi')?.interviewed_at).toBeTruthy();
  });

  it('moves liked teachers into Candidates once, as hiring fair candidates', async () => {
    const view = await svc.schoolView(store, teachers, fair, 's_a', NOW);
    await svc.decideApplicant(store, 's_a', view.applicants[0].id, 'shortlisted', 'Good');
    await svc.decideApplicant(store, 's_a', view.applicants[1].id, 'not_selected', '');
    const result = await followup.moveToCandidates(store, teachers, fair, 's_a', {}, NOW);
    expect(result).toMatchObject({ moved: 1, already: 0, sent: 0 });
    const made = db.getCandidatesBySchool('s_a');
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ name: 'asha', source: 'hiring_fair', source_label: 'Day Fair', applied_subject: 'Mathematics' });
    expect(await followup.moveToCandidates(store, teachers, fair, 's_a', {}, NOW)).toMatchObject({ moved: 0, already: 1 });
    expect(db.getCandidatesBySchool('s_a')).toHaveLength(1);
    await expect(followup.moveToCandidates(store, teachers, fair, 's_a', {}, new Date('2027-06-01T00:00:00Z'))).rejects.toThrow('over');
    expect((await svc.schoolView(store, teachers, fair, 's_a', NOW)).stats.moved_to_candidates).toBe(1);
  });

  it('makes the school and platform reports', async () => {
    const mine = await reports.schoolReport(store, teachers, fair, 's_a', NOW);
    expect(mine.stats).toMatchObject({ teachers: 2, checked_in: 1, interviewed: 1, shortlisted: 1, not_selected: 1, moved_to_candidates: 1 });
    expect(mine.csv.split('\r\n')[0]).toContain('Decision');
    expect(mine.csv).toContain('asha');
    const owner = await reports.ownerReport(store, teachers, fair);
    expect(owner.totals).toMatchObject({ registered: 2, checked_in: 1, applications: 2, shortlisted: 1 });
    expect(owner.schools[0]).toMatchObject({ school_name: 'School A', shortlisted: 1 });
    expect(owner.teachers_csv).toContain('ravi@x.in');
  });
});
