import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { School } from '../types';
import type { TeacherStore } from '../teacherAccounts/types';
import type { Fair, FairStore } from './types';

const NOW = new Date('2027-01-10T06:00:00Z');
const FAIR_DAY = new Date('2027-02-06T06:00:00Z');

/** Discount codes, add-ons, finding teachers, fair day, reminders, the career pass and the booth guarantee. */
describe('hiring fair extras', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('../db').db;
  let svc: typeof import('./service');
  let rules: typeof import('./rules');
  let invites: typeof import('./invites');
  let live: typeof import('./live');
  let career: typeof import('./career');
  let reminders: typeof import('./reminders');
  let store: FairStore;
  let teachers: TeacherStore;
  let fair: Fair;
  let asha = '';
  let ravi = '';
  const boothA = 'booth_city-fair_s_a';
  const boothB = 'booth_city-fair_s_b';

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairs-more-'));
    process.chdir(dir);
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.resetModules();
    ({ db } = await import('../db'));
    svc = await import('./service');
    rules = await import('./rules');
    invites = await import('./invites');
    live = await import('./live');
    career = await import('./career');
    reminders = await import('./reminders');
    store = (await import('./store')).memoryFairStore();
    teachers = (await import('../teacherAccounts/memoryStore')).memoryTeacherStore();
    for (const id of ['s_a', 's_b', 's_c']) {
      db.createSchool({ id, name: `School ${id}`, code: id, status: 'onboarding', branches: [], primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as unknown as School);
    }
    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gst: 'added', upi_id: 'x@upi', packs: [500] });
    const teacher = async (name: string, phone: string) => {
      const t = await teachers.createTeacher({ name: `${name} Kumar`, email: `${name}@x.in`, phone, password_hash: 'x' });
      await teachers.saveProfile({
        teacher_id: t.id, location: 'Hyderabad', subjects: ['Maths'], grades: ['6-8'], boards: [], languages: [], qualification: 'B.Ed',
        experience_band: '2 – 4 years', current_employer: 'Old School', expected_salary_monthly: 30000, notice_period: '', about: '', updated_at: NOW.toISOString(),
      });
      return t.id;
    };
    asha = await teacher('asha', '9000000001');
    ravi = await teacher('ravi', '9000000002');
    fair = await svc.createFair(store, {
      name: 'City Fair', starts_on: '2027-02-06', ends_on: '2027-02-07', status: 'open', packages: rules.DEFAULT_PACKAGES, addons: rules.DEFAULT_ADDONS,
      early_bird_until: '2027-01-15', early_bird_percent: 20, guarantee_min: 5,
    }, NOW);
  });
  afterAll(() => {
    process.chdir(cwd);
    vi.unstubAllEnvs();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('takes the early-bird discount, then the code, and enforces the code rules', async () => {
    await svc.saveCoupon(store, { code: 'first10', percent_off: 10, max_uses: 1 }, NOW);
    await svc.saveCoupon(store, { code: 'ONLYC', amount_off_inr: 1000, max_uses: 5, school_id: 's_c' }, NOW);
    await svc.saveCoupon(store, { code: 'OLD', percent_off: 50, max_uses: 5, until: '2027-01-01' }, NOW);
    const booth = await svc.chooseTicket(store, fair, 's_a', 'starter', NOW, { room: 2 }, 'first10');
    // 4,999 + 2 × 1,500 = 7,999; 20% early bird = 1,600; 10% of 6,399 = 640.
    expect([booth.list_price_inr, booth.discount_inr, booth.price_inr, booth.coupon_code]).toEqual([7999, 2240, 5759, 'FIRST10']);
    await expect(svc.chooseTicket(store, fair, 's_b', 'hiring', NOW, {}, 'FIRST10')).rejects.toThrow('used up');
    await expect(svc.chooseTicket(store, fair, 's_b', 'hiring', NOW, {}, 'ONLYC')).rejects.toThrow('not valid');
    await expect(svc.chooseTicket(store, fair, 's_b', 'hiring', NOW, {}, 'OLD')).rejects.toThrow('expired');
    await expect(svc.chooseTicket(store, fair, 's_b', 'hiring', NOW, { room: 11 })).rejects.toThrow('at most 10');
    const late = await svc.chooseTicket(store, fair, 's_b', 'hiring', new Date('2027-01-20T06:00:00Z'));
    expect(late.price_inr).toBe(11999);
    expect((await svc.listCoupons(store)).find((c) => c.id === 'FIRST10')?.used).toBe(1);
  });

  it('gives a booth what its add-ons bought, and no more', async () => {
    await svc.decideBooth(store, fair, boothA, 'confirm', '', NOW);
    await svc.decideBooth(store, fair, boothB, 'confirm', '', NOW);
    const rooms = ['https://meet.google.com/a', 'https://meet.google.com/b', 'https://meet.google.com/c'];
    const vacancy = { title: 'Maths teacher', featured: true };
    await expect(svc.saveBooth(store, fair, 's_a', { vacancies: [vacancy], room_links: rooms })).rejects.toThrow('featured vacancy');
    await svc.saveBooth(store, fair, 's_a', { vacancies: [{ title: 'Maths teacher' }], room_links: rooms });
    await expect(svc.saveBooth(store, fair, 's_a', { room_links: [...rooms, 'https://meet.google.com/d'] })).rejects.toThrow('3 interview rooms');
    await expect(svc.saveBooth(store, fair, 's_a', { talks: [{ title: 'Hello', date: '2027-02-06', time: '11:00', link: 'https://x.in' }] })).rejects.toThrow('does not include talks');
    await svc.decideBooth(store, fair, boothA, 'addon', '', NOW, 'featured-vacancy');
    await svc.saveBooth(store, fair, 's_a', { vacancies: [vacancy], room_links: rooms });
    await svc.saveBooth(store, fair, 's_b', { vacancies: [{ title: 'Science teacher' }], room_links: ['https://meet.google.com/z'] });
    expect((await svc.publicView(store, fair, null, NOW)).booths.find((b) => b.id === boothA)?.vacancies[0].featured).toBe(true);
  });

  it('lets a school with invites find only teachers who agreed, without their contacts', async () => {
    await svc.register(store, fair, asha, { consent: true, open_to_invites: true, whatsapp_ok: true }, NOW);
    await svc.register(store, fair, ravi, { consent: true }, NOW);
    await expect(invites.searchTeachers(store, teachers, fair, 's_a', {})).rejects.toThrow('does not include searching');
    const found = await invites.searchTeachers(store, teachers, fair, 's_b', { subject: 'math' });
    expect(found.teachers.map((t) => t.first_name)).toEqual(['asha']);
    expect(found.invites_left).toBe(100);
    const json = JSON.stringify(found);
    for (const secret of ['asha@x.in', '9000000001', 'Kumar', asha]) expect(json).not.toContain(secret);
    const vacancyB = (await store.get('booth', boothB))!.vacancies[0].id;
    await invites.inviteTeacher(store, teachers, fair, 's_b', found.teachers[0].id, vacancyB, 'Come and meet us', 'http://localhost', NOW);
    await expect(invites.inviteTeacher(store, teachers, fair, 's_b', found.teachers[0].id, vacancyB, '', 'http://localhost', NOW)).rejects.toThrow('already invited');
    await expect(invites.inviteTeacher(store, teachers, fair, 's_b', `reg_city-fair_${ravi}`, vacancyB, '', 'http://localhost', NOW)).rejects.toThrow('not found');
    await expect(invites.inviteTeacher(store, teachers, fair, 's_b', 'reg_city-fair_' + asha, vacancyB, '', 'http://localhost', NOW)).rejects.toThrow('not found');
    const me = (await svc.publicView(store, fair, asha, NOW)).me;
    expect(me?.invites).toEqual([expect.objectContaining({ school_name: 'School s_b', vacancy_title: 'Science teacher', message: 'Come and meet us' })]);
  });

  it('runs the desk queue on fair day, and keeps chat to applications', async () => {
    const vacancyA = (await store.get('booth', boothA))!.vacancies[0].id;
    await svc.apply(store, teachers, fair, asha, boothA, vacancyA, NOW);
    await expect(live.setDesk(store, fair, 's_a', true, NOW)).rejects.toThrow('days of the fair');
    await live.setDesk(store, fair, 's_a', true, FAIR_DAY);
    await expect(live.joinQueue(store, fair, ravi, boothA, FAIR_DAY)).rejects.toThrow('Apply');
    await live.joinQueue(store, fair, asha, boothA, FAIR_DAY);
    await expect(live.joinQueue(store, fair, asha, boothA, FAIR_DAY)).rejects.toThrow('already');
    expect((await live.teacherLive(store, fair, asha, FAIR_DAY)).queues[0]).toMatchObject({ status: 'waiting', ahead: 0, room_link: '' });
    const called = await live.callNext(store, fair, 's_a', 1, FAIR_DAY);
    expect(called?.teacher_id).toBe(asha);
    expect((await live.teacherLive(store, fair, asha, FAIR_DAY)).queues[0]).toMatchObject({ status: 'called', room_link: 'https://meet.google.com/b' });
    expect(JSON.stringify(await live.teacherLive(store, fair, ravi, FAIR_DAY))).not.toContain('meet.google.com');

    await expect(live.sendMessage(store, fair, 'teacher', ravi, boothA, null, 'Hello', FAIR_DAY)).rejects.toThrow('application');
    await expect(live.sendMessage(store, fair, 'school', 's_a', boothA, ravi, 'Hello', FAIR_DAY)).rejects.toThrow('application');
    await expect(live.sendMessage(store, fair, 'school', 's_b', boothA, asha, 'Hello', FAIR_DAY)).rejects.toThrow('not found');
    await live.sendMessage(store, fair, 'teacher', asha, boothA, null, 'Is the job full time?', FAIR_DAY);
    await live.sendMessage(store, fair, 'school', 's_a', boothA, asha, 'Yes.', FAIR_DAY);
    const desk = await live.schoolLive(store, teachers, fair, 's_a', FAIR_DAY);
    expect(desk.conversations[0].messages.map((m) => m.text)).toEqual(['Is the job full time?', 'Yes.']);
    expect(desk.queue[0]).toMatchObject({ name: 'asha Kumar', status: 'called', room: 1 });
    expect((await live.ownerLive(store, teachers, fair, FAIR_DAY)).teachers_online).toBe(2);
  });

  it('takes reports, and the owner can remove a teacher from the fair', async () => {
    await live.reportSchool(store, fair, asha, boothB, 'Asked me for a fee', FAIR_DAY);
    const vacancyA = (await store.get('booth', boothA))!.vacancies[0].id;
    await svc.apply(store, teachers, fair, ravi, boothA, vacancyA, NOW);
    const ravisApplication = (await store.list('application', { teacher_id: ravi }))[0].id;
    await expect(live.reportTeacher(store, fair, 's_b', ravisApplication, 'Rude', FAIR_DAY)).rejects.toThrow('not found');
    await live.reportTeacher(store, fair, 's_a', ravisApplication, 'Rude in the interview', FAIR_DAY);
    const { reports } = await live.ownerLive(store, teachers, fair, FAIR_DAY);
    expect(reports.map((r) => [r.by, r.school_name, r.teacher_name])).toEqual(expect.arrayContaining([
      ['teacher', 'School s_b', 'asha Kumar'], ['school', 'School s_a', 'ravi Kumar'],
    ]));
    await live.blockTeacher(store, fair, ravi, true);
    await expect(live.sendMessage(store, fair, 'teacher', ravi, boothA, null, 'Hi', FAIR_DAY)).rejects.toThrow('removed');
    expect((await svc.publicView(store, fair, ravi, NOW)).me?.blocked).toBe(true);
    await live.closeReport(store, fair, reports[0].id);
  });

  it('reminds the day before and two hours before, once each', () => {
    const at = (h: number) => new Date(Date.parse('2027-02-06T05:00:00Z') - h * 3_600_000);
    const b = { starts_at: '2027-02-06T05:00:00.000Z', reminded: [] as string[] };
    expect(reminders.dueReminder(b, at(30))).toBeNull();
    expect(reminders.dueReminder(b, at(20))).toBe('day');
    expect(reminders.dueReminder({ ...b, reminded: ['day'] }, at(20))).toBeNull();
    expect(reminders.dueReminder({ ...b, reminded: ['day'] }, at(2.5))).toBeNull();
    expect(reminders.dueReminder({ ...b, reminded: ['day'] }, at(1))).toBe('soon');
    expect(reminders.dueReminder(b, at(-1))).toBeNull();
  });

  it('gives the career pass tools only to pass holders, and a badge for a passed test', async () => {
    const profile = await teachers.getProfile(asha);
    await expect(career.careerView(store, fair, asha, profile)).rejects.toThrow('career pass');
    await store.update('registration', `reg_city-fair_${asha}`, { pass: 'paid' });
    await expect(career.startPractice(store, fair, asha, profile)).rejects.toThrow('not switched on');
    await store.insert({
      kind: 'quiz', id: 'quiz_city-fair_maths', fair_id: fair.id, subject: 'Maths',
      questions: Array.from({ length: 10 }, (_, i) => ({ q: `Q${i}`, options: ['a', 'b', 'c', 'd'], answer: i % 4 })),
    });
    await expect(career.startTest(store, fair, asha, profile, 'Physics', FAIR_DAY)).rejects.toThrow('subjects on your profile');
    await career.startTest(store, fair, asha, profile, 'Maths', FAIR_DAY);
    const view = await career.careerView(store, fair, asha, profile, FAIR_DAY);
    expect(JSON.stringify(view.open_test)).not.toContain('answer');
    const answers = Array.from({ length: 10 }, (_, i) => (i < 8 ? i % 4 : (i + 1) % 4));
    expect(await career.submitTest(store, fair, asha, answers, new Date(FAIR_DAY.getTime() + 5 * 60_000))).toBe(80);
    const applicants = (await svc.schoolView(store, teachers, fair, 's_a', NOW)).applicants;
    expect(applicants.find((a) => a.name === 'asha Kumar')?.badge).toBe('Maths test 80%');
    await career.startTest(store, fair, asha, profile, 'Maths', FAIR_DAY);
    expect(await career.submitTest(store, fair, asha, answers, new Date(FAIR_DAY.getTime() + 30 * 60_000))).toBe(0);
    await expect(career.startTest(store, fair, asha, profile, 'Maths', FAIR_DAY)).rejects.toThrow('both test attempts');
    expect((await career.certificate(store, fair, asha, 'asha Kumar')).test).toEqual({ subject: 'Maths', score: 80 });
  });

  it('owes a half-price code to a booth below the guarantee, once', async () => {
    const view = await svc.ownerView(store, teachers, fair);
    expect(view.booths.find((b) => b.id === boothA)).toMatchObject({ teachers: 2, below_guarantee: true, guarantee_coupon: null });
    const coupon = await svc.giveGuaranteeCoupon(store, fair, boothA, NOW);
    expect(coupon).toMatchObject({ percent_off: 50, max_uses: 1, school_id: 's_a', fair_id: 'all' });
    expect((await svc.giveGuaranteeCoupon(store, fair, boothA, NOW)).id).toBe(coupon.id);
    expect((await svc.ownerView(store, teachers, fair)).booths.find((b) => b.id === boothA)?.guarantee_coupon).toBe(coupon.id);
  });

  it('removes everything a deleted teacher did at the fair', async () => {
    await svc.removeTeacher(store, asha);
    for (const kind of ['invite', 'queue', 'message', 'career', 'registration'] as const) {
      expect(await store.list(kind, { teacher_id: asha })).toHaveLength(0);
    }
  });
});
