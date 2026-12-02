import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { School } from '../types';
import type { Fair, FairStore } from './types';
import type { TeacherStore } from '../teacherAccounts/types';

const NOW = new Date('2027-01-10T06:00:00Z');

describe('hiring fairs', () => {
  const cwd = process.cwd();
  let dir = '';
  let db: typeof import('../db').db;
  let svc: typeof import('./service');
  let rules: typeof import('./rules');
  let store: FairStore;
  let teachers: TeacherStore;
  let asha = '';
  let ravi = '';
  let fair: Fair;
  const boothId = 'booth_hyderabad-fair_s_a';

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fairs-'));
    process.chdir(dir);
    vi.resetModules();
    ({ db } = await import('../db'));
    svc = await import('./service');
    rules = await import('./rules');
    store = (await import('./store')).memoryFairStore();
    teachers = (await import('../teacherAccounts/memoryStore')).memoryTeacherStore();
    for (const id of ['s_a', 's_b']) {
      db.createSchool({ id, name: `School ${id}`, code: id, status: 'onboarding', branches: [], primary_contact: { name: 'A', email: 'a@x.in', phone: '' } } as unknown as School);
    }
    db.savePlatformBilling({ business_name: 'Edcruiter', address: 'Hyderabad', gst: 'added', upi_id: 'x@upi', packs: [500] });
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
  });
  afterAll(() => {
    process.chdir(cwd);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the OS */ }
  });

  it('creates a fair once, and refuses a public one with no packages', async () => {
    const input = { name: 'Hyderabad Fair', starts_on: '2027-02-06', ends_on: '2027-02-07', packages: rules.DEFAULT_PACKAGES };
    fair = await svc.createFair(store, input, NOW);
    expect(fair.status).toBe('draft');
    await expect(svc.createFair(store, input, NOW)).rejects.toThrow('already a fair');
    await expect(svc.updateFair(store, fair.id, { status: 'open', packages: [] })).rejects.toThrow('package');
    await expect(svc.publicFair(store, fair.slug)).rejects.toThrow('not found');
  });

  it('sells a booth with GST and shows it only after payment', async () => {
    await expect(svc.chooseTicket(store, fair, 's_a', 'starter', NOW)).rejects.toThrow('not on sale');
    fair = await svc.updateFair(store, fair.id, { status: 'open' });
    const booth = await svc.chooseTicket(store, fair, 's_a', 'starter', NOW);
    expect([booth.price_inr, booth.gst_inr, booth.total_inr]).toEqual([4999, 899.82, 5898.82]);
    await svc.saveBooth(store, fair, 's_a', {
      vacancies: [{ title: 'Maths teacher', salary_min: 25000, salary_max: 35000 }],
      room_links: ['https://meet.google.com/abc-defg-hij'],
      windows: [{ date: '2027-02-06', from: '10:00', to: '10:30', minutes: 15 }],
    });
    expect((await svc.publicView(store, fair, null, NOW)).booths).toHaveLength(0);
    await svc.claimBoothPayment(store, fair, 's_a', 'utr1234567890');
    await expect(svc.chooseTicket(store, fair, 's_a', 'hiring', NOW)).rejects.toThrow('already paid');
    await svc.decideBooth(store, fair, boothId, 'confirm', '', NOW);
    const view = await svc.publicView(store, fair, null, NOW);
    expect(view.booths).toHaveLength(1);
    expect(view.booths[0].slots).toHaveLength(2);
    expect(JSON.stringify(view)).not.toContain('meet.google.com');
  });

  it('holds a school to its package and the fair hours', async () => {
    const save = (raw: Record<string, unknown>) => svc.saveBooth(store, fair, 's_a', raw);
    await expect(save({ vacancies: Array.from({ length: 6 }, (_, i) => ({ title: `Post ${i}` })) })).rejects.toThrow('allows 5');
    await expect(save({ room_links: ['https://a.in/1', 'https://a.in/2'] })).rejects.toThrow('1 interview rooms');
    await expect(save({ room_links: ['javascript:alert(1)'] })).rejects.toThrow('https');
    await expect(save({ windows: [{ date: '2027-02-09', from: '10:00', to: '11:00' }] })).rejects.toThrow('day of the fair');
    await expect(save({ windows: [{ date: '2027-02-06', from: '08:00', to: '11:00' }] })).rejects.toThrow('between');
  });

  it('lets a teacher register, apply and book, and nobody take a taken slot', async () => {
    const booth = (await svc.publicView(store, fair, null, NOW)).booths[0];
    const [first, second] = booth.slots.map((s) => s.starts_at);
    const vacancy = booth.vacancies[0].id;
    await expect(svc.apply(store, teachers, fair, asha, boothId, vacancy, NOW)).rejects.toThrow('Register');
    await expect(svc.register(store, fair, asha, {}, NOW)).rejects.toThrow('agree');
    for (const t of [asha, ravi]) await svc.register(store, fair, t, { consent: true, source: 'meta<script>' }, NOW);
    await expect(svc.book(store, fair, asha, boothId, first, NOW)).rejects.toThrow('Apply');
    for (const t of [asha, ravi]) await svc.apply(store, teachers, fair, t, boothId, vacancy, NOW);
    await svc.apply(store, teachers, fair, asha, boothId, vacancy, NOW);
    await svc.book(store, fair, asha, boothId, first, NOW);
    await expect(svc.book(store, fair, ravi, boothId, first, NOW)).rejects.toThrow('just took');
    await expect(svc.book(store, fair, asha, boothId, second, NOW)).rejects.toThrow('already have');
    await svc.book(store, fair, ravi, boothId, second, NOW);
    expect((await svc.publicView(store, fair, asha, NOW)).me?.interviews[0].room_link).toContain('meet.google.com');
    expect((await svc.publicView(store, fair, null, NOW)).booths[0].slots).toHaveLength(0);
    await expect(svc.saveBooth(store, fair, 's_a', { windows: [] })).rejects.toThrow('already booked');
  });

  it('shows a school only its own applicants, and hides contacts later', async () => {
    await svc.giveBooth(store, fair, 's_b', 'starter', NOW);
    expect((await svc.schoolView(store, teachers, fair, 's_b', NOW)).applicants).toHaveLength(0);
    const mine = await svc.schoolView(store, teachers, fair, 's_a', NOW);
    expect(mine.applicants.map((a) => a.name)).toEqual(['asha', 'ravi']);
    expect(mine.applicants[0].phone).toBe('9000000001');
    const later = await svc.schoolView(store, teachers, fair, 's_a', new Date('2027-04-01T06:00:00Z'));
    expect([later.applicants[0].phone, later.applicants[0].email]).toEqual([null, null]);
    await expect(svc.decideApplicant(store, 's_b', mine.applicants[0].id, 'shortlisted', '')).rejects.toThrow('not found');
    await svc.decideApplicant(store, 's_a', mine.applicants[0].id, 'shortlisted', 'Strong demo');
    expect(JSON.stringify(await svc.publicView(store, fair, asha, NOW))).not.toContain('Strong demo');
  });

  it('adds up the fair for the owner', async () => {
    fair = await svc.updateFair(store, fair.id, { ad_spend_inr: 1000 });
    const { report } = await svc.ownerView(store, teachers, fair);
    expect(report).toMatchObject({ paid_booths: 2, registrations: 2, applications: 2, interviews: 2, booth_money_inr: 4999, profit_inr: 3999, cost_per_registration_inr: 500 });
    expect(report.sources).toEqual({ metascript: 2 });
  });

  it('hides a hidden or suspended school and stops after the apply window', async () => {
    await svc.decideBooth(store, fair, boothId, 'hide', '', NOW);
    expect((await svc.publicView(store, fair, null, NOW)).booths.map((b) => b.id)).toEqual(['booth_hyderabad-fair_s_b']);
    await svc.decideBooth(store, fair, boothId, 'show', '', NOW);
    const late = new Date('2027-02-20T06:00:00Z');
    expect((await svc.publicView(store, fair, null, late)).taking_applications).toBe(false);
    await expect(svc.register(store, fair, 't_new', { consent: true }, late)).rejects.toThrow('not taking');
  });

  it('removes a deleted teacher from fairs', async () => {
    await svc.removeTeacher(store, asha);
    expect((await store.list('application')).map((a) => a.teacher_id)).toEqual([ravi]);
    expect(await store.list('booking', { teacher_id: asha })).toHaveLength(0);
  });
});
