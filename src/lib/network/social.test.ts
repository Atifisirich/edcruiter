import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jobs: Record<string, unknown>[] = [];
const whatsapp: { toRaw: string; template: string; bodyParams: string[] }[] = [];

vi.mock('../db', () => ({
  db: {
    getSchoolById: (id: string) => (id === 'sch1' ? { id: 'sch1', name: 'Sunrise School', status: 'active', logo_url: '' } : undefined),
    getSchools: () => [{ id: 'sch1', name: 'Sunrise School' }],
    getPublicJobs: () => jobs,
  },
}));
vi.mock('../emailClient', () => ({ emailIsConfigured: () => false, sendEmail: async () => ({ id: 'x' }) }));
vi.mock('../whatsappClient', () => ({
  sendPlatformTemplate: async (m: { toRaw: string; template: string; bodyParams: string[] }) => { whatsapp.push(m); return { ok: true, waMessageId: 'w' }; },
}));

import { memoryFairStore, setFairStoreForTests } from '../fairs/store';
import { memoryTeacherStore } from '../teacherAccounts/memoryStore';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import { addComment, createPost, createSchoolPost, endorse, feed } from './community';
import { connect, connectionCount, connectionState, myNetwork, respond, searchPeople } from './connections';
import { inbox, openThread, schoolParty, sendMessage, teacherParty, unreadMessages } from './messages';
import { markAllRead, myNotifications, unreadNotifications } from './notifications';
import { memoryNetworkStore, setNetworkStoreForTests } from './records';
import { runJobAlerts, saveAlertPref, setFollow } from './schools';
import { savePage } from './service';
import { memoryPageStore, type PageStore } from './store';
import { inviteTalent } from './talent';
import type { NetworkStore } from './types';

let teachers: TeacherStore;
let pages: PageStore;
let net: NetworkStore;
let priya: Teacher;
let ravi: Teacher;
let meena: Teacher;
const verified = '2026-11-01T00:00:00Z';

beforeEach(async () => {
  jobs.length = 0;
  whatsapp.length = 0;
  teachers = memoryTeacherStore();
  pages = memoryPageStore();
  net = memoryNetworkStore();
  setFairStoreForTests(memoryFairStore());
  setNetworkStoreForTests(net);
  priya = await teachers.createTeacher({ name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543210', password_hash: 'x', email_verified_at: verified });
  ravi = await teachers.createTeacher({ name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9876543211', password_hash: 'x', email_verified_at: verified });
  meena = await teachers.createTeacher({ name: 'Meena Iyer', email: 'meena@example.com', phone: '9876543212', password_hash: 'x', email_verified_at: verified });
  await teachers.saveProfile({
    teacher_id: ravi.id, location: 'Pune', subjects: ['Physics'], grades: [], boards: [], languages: [], qualification: '',
    experience_band: '', current_employer: '', expected_salary_monthly: null, notice_period: '', about: '', updated_at: verified,
  });
  await savePage(pages, priya, { handle: 'priya-maths', visibility: 'public', skills: 'Algebra' });
  await savePage(pages, ravi, { handle: 'ravi-physics', visibility: 'public' });
  await savePage(pages, meena, { handle: 'meena-iyer', visibility: 'schools' });
});

afterEach(() => {
  setFairStoreForTests(undefined);
  setNetworkStoreForTests(undefined);
  delete process.env.WHATSAPP_JOB_ALERTS;
});

describe('connections', () => {
  it('asks, accepts, and tells both sides', async () => {
    expect(await connect(net, pages, priya, 'ravi-physics')).toBe('sent');
    expect(await connectionState(net, ravi.id, priya.id)).toBe('received');
    expect((await myNotifications(net, ravi.id))[0].type).toBe('connection_request');
    // Asking back accepts.
    expect(await connect(net, pages, ravi, 'priya-maths')).toBe('connected');
    expect(await connectionCount(net, priya.id)).toBe(1);
    expect((await myNotifications(net, priya.id))[0].type).toBe('connection_accepted');
    const mine = await myNetwork(net, teachers, pages, priya.id);
    expect(mine.connections.map((p) => p.name)).toEqual(['Ravi Kumar']);
    await respond(net, priya, ravi.id, false);
    expect(await connectionState(net, priya.id, ravi.id)).toBe('none');
  });

  it('refuses yourself, hidden pages, and unconfirmed emails', async () => {
    await expect(connect(net, pages, priya, 'priya-maths')).rejects.toThrow(/own page/);
    await savePage(pages, ravi, { visibility: 'hidden' });
    await expect(connect(net, pages, priya, 'ravi-physics')).rejects.toThrow(/not found/);
    const asha = await teachers.createTeacher({ name: 'Asha', email: 'asha@example.com', phone: '9876543219', password_hash: 'x' });
    await expect(connect(net, pages, asha, 'priya-maths')).rejects.toThrow(/Confirm your email/);
  });

  it('teachers find only public pages', async () => {
    const found = await searchPeople(net, teachers, pages, priya.id, { subject: 'phys' });
    expect(found.map((p) => p.handle)).toEqual(['ravi-physics']);
    const all = await searchPeople(net, teachers, pages, priya.id, {});
    expect(all.map((p) => p.handle)).not.toContain('meena-iyer');
    expect(JSON.stringify(all)).not.toMatch(/@example|98765/);
  });
});

describe('messages', () => {
  it('only between connected teachers, with unread counts', async () => {
    await expect(sendMessage(net, teachers, teacherParty(priya.id), teacherParty(ravi.id), 'Hi')).rejects.toThrow(/Connect/);
    await connect(net, pages, priya, 'ravi-physics');
    await connect(net, pages, ravi, 'priya-maths');
    await sendMessage(net, teachers, teacherParty(priya.id), teacherParty(ravi.id), 'Hi Ravi');
    await sendMessage(net, teachers, teacherParty(priya.id), teacherParty(ravi.id), 'Are you at the fair?');
    expect(await unreadMessages(net, teacherParty(ravi.id))).toBe(2);
    const box = await inbox(net, teachers, pages, teacherParty(ravi.id));
    expect(box[0]).toMatchObject({ unread: 2, last_text: 'Are you at the fair?', mine_last: false });
    expect(box[0].with.name).toBe('Priya Sharma');
    const t = await openThread(net, teacherParty(ravi.id), box[0].id);
    expect(t.messages.map((m) => m.text)).toEqual(['Hi Ravi', 'Are you at the fair?']);
    expect(await unreadMessages(net, teacherParty(ravi.id))).toBe(0);
    await expect(openThread(net, teacherParty(meena.id), box[0].id)).rejects.toThrow(/not found/);
  });

  it('a school writes only to teachers it invited; the teacher replies', async () => {
    await expect(sendMessage(net, teachers, schoolParty('sch1'), teacherParty(priya.id), 'Hello')).rejects.toThrow(/Invite/);
    await inviteTalent(pages, teachers, net, 'sch1', 'priya-maths', '', '', 'https://edcruiter.test');
    expect((await myNotifications(net, priya.id))[0].type).toBe('school_invite');
    await sendMessage(net, teachers, schoolParty('sch1'), teacherParty(priya.id), 'Can you come on Saturday?', 'Anita (HR)');
    const box = await inbox(net, teachers, pages, teacherParty(priya.id));
    expect(box[0].with).toMatchObject({ name: 'Sunrise School', school_id: 'sch1' });
    await sendMessage(net, teachers, teacherParty(priya.id), schoolParty('sch1'), 'Yes, 10 am works.');
    const school = await openThread(net, schoolParty('sch1'), box[0].id);
    expect(school.messages.map((m) => [m.mine, m.text])).toEqual([[true, 'Can you come on Saturday?'], [false, 'Yes, 10 am works.']]);
  });
});

describe('notifications and school posts', () => {
  it('tells a teacher about comments and endorsements, and clears', async () => {
    const post = await createPost(net, priya, { text: 'Tips for board exams?' });
    await addComment(net, ravi, post.id, 'Past papers!');
    await addComment(net, priya, post.id, 'Thanks');
    await endorse(net, pages, ravi, 'priya-maths', 'Algebra', true);
    const list = await myNotifications(net, priya.id);
    expect(list.map((n) => n.type).sort()).toEqual(['comment', 'endorsement']);
    expect(await unreadNotifications(net, priya.id)).toBe(2);
    await markAllRead(net, priya.id);
    expect(await unreadNotifications(net, priya.id)).toBe(0);
  });

  it('school posts show in the feed as the school', async () => {
    await createSchoolPost(net, 'sch1', { text: 'Walk-in interviews on Saturday' });
    const f = await feed(net, teachers, pages, priya.id);
    expect(f.posts[0].author).toMatchObject({ name: 'Sunrise School', school_id: 'sch1' });
    expect(f.posts[0].mine).toBe(false);
    for (let i = 0; i < 4; i++) await createSchoolPost(net, 'sch1', { text: `Post ${i}` });
    await expect(createSchoolPost(net, 'sch1', { text: 'One more' })).rejects.toThrow(/5 times a day/);
  });
});

describe('WhatsApp job alerts', () => {
  it('sends only when switched on and the teacher asked for it', async () => {
    const now = new Date('2026-12-03T10:00:00Z');
    jobs.push({ id: 'j1', school_id: 'sch1', school_name: 'Sunrise School', title: 'Maths TGT', subject: 'Mathematics', segment: '', location: 'Pune', salary_range: '', posted_date: '2026-12-02' });
    await setFollow(net, priya, 'sch1', true, new Date('2026-11-25T00:00:00Z'));
    await saveAlertPref(net, priya, { followed: true, whatsapp: true }, new Date('2026-11-25T00:00:00Z'));
    expect(await runJobAlerts(net, teachers, 'https://edcruiter.test', now)).toBe(0);
    process.env.WHATSAPP_JOB_ALERTS = 'on';
    expect(await runJobAlerts(net, teachers, 'https://edcruiter.test', now)).toBe(1);
    expect(whatsapp[0]).toMatchObject({ toRaw: '9876543210', template: 'job_alert', bodyParams: ['Priya', 'Maths TGT', 'Sunrise School', 'Pune'] });
    expect(await runJobAlerts(net, teachers, 'https://edcruiter.test', now)).toBe(0);
  });
});
