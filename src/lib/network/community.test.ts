import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { to: string; subject: string; text: string }[] = [];
const jobs: Record<string, unknown>[] = [];

vi.mock('../db', () => ({
  db: {
    getSchoolById: (id: string) => (id === 'sch1' ? { id: 'sch1', name: 'Sunrise School', status: 'active', branches: [{ name: 'Main', location: 'Pune' }] } : id === 'sch2' ? { id: 'sch2', name: 'Closed School', status: 'suspended' } : undefined),
    getSchools: () => [{ id: 'sch1', name: 'Sunrise School' }],
    getPublicJobs: () => jobs,
  },
}));
vi.mock('../emailClient', () => ({
  emailIsConfigured: () => true,
  sendEmail: async (m: { to: string; subject: string; text: string }) => { sent.push(m); return { id: 'x' }; },
}));

import { memoryFairStore, setFairStoreForTests } from '../fairs/store';
import { memoryTeacherStore } from '../teacherAccounts/memoryStore';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import {
  addComment, createPost, decideRecommendation, deleteOwn, endorse, feed, peopleSay, recommend, report, setHelpful, setMembership, suggestedGroups,
} from './community';
import { certificate, courseView, markLesson, saveCourse, submitQuiz } from './courses';
import { closeReport, setBlock } from './moderation';
import { memoryNetworkStore, setNetworkStoreForTests } from './records';
import { jobsFor, runJobAlerts, saveSchoolPage, schoolList, schoolView, setFollow, saveAlertPref } from './schools';
import { savePage } from './service';
import { memoryPageStore, type PageStore } from './store';
import { inviteTalent, searchTalent, setQuota } from './talent';
import type { AlertPref, NetworkStore } from './types';

let teachers: TeacherStore;
let pages: PageStore;
let net: NetworkStore;
let priya: Teacher;
let ravi: Teacher;

const job = (id: string, posted: string, extra: Record<string, unknown> = {}) => ({
  id, school_id: 'sch1', school_name: 'Sunrise School', title: 'Maths teacher', subject: 'Mathematics', segment: 'Secondary', location: 'Pune', salary_range: '', posted_date: posted, ...extra,
});

beforeEach(async () => {
  sent.length = 0;
  jobs.length = 0;
  teachers = memoryTeacherStore();
  pages = memoryPageStore();
  net = memoryNetworkStore();
  setFairStoreForTests(memoryFairStore());
  setNetworkStoreForTests(net);
  priya = await teachers.createTeacher({ name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543210', password_hash: 'x', email_verified_at: '2026-11-01T00:00:00Z' });
  ravi = await teachers.createTeacher({ name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9876543211', password_hash: 'x', email_verified_at: '2026-11-01T00:00:00Z' });
  await teachers.saveProfile({
    teacher_id: priya.id, location: 'Pune', subjects: ['Mathematics'], grades: ['9'], boards: ['CBSE'], languages: ['English'],
    qualification: 'B.Ed', experience_band: '5 – 10 years', current_employer: '', expected_salary_monthly: 45000, notice_period: '',
    about: 'Maths with games.', updated_at: new Date().toISOString(),
  });
  await savePage(pages, priya, { handle: 'priya-maths', visibility: 'schools', open_to_work: true, skills: 'Algebra, Games' });
  await savePage(pages, ravi, { handle: 'ravi-kumar', visibility: 'public' });
});

afterEach(() => {
  setFairStoreForTests(undefined);
  setNetworkStoreForTests(undefined);
});

describe('school pages and following', () => {
  it('shows an active school with its page and jobs, never a suspended one', async () => {
    expect(await schoolView(net, 'sch1')).toBeNull();
    await saveSchoolPage(net, 'sch1', { tagline: 'Teachers first', website: 'sunrise.edu.in', why_join: ['Training', ''], photos: [] });
    const view = await schoolView(net, 'sch1', priya.id);
    expect(view?.tagline).toBe('Teachers first');
    expect(view?.website).toBe('https://sunrise.edu.in/');
    expect(view?.why_join).toEqual(['Training']);
    expect(view?.following).toBe(false);
    await expect(saveSchoolPage(net, 'sch2', {})).rejects.toThrow(/not found/);
    await setFollow(net, priya, 'sch1', true);
    await setFollow(net, priya, 'sch1', true);
    expect((await schoolView(net, 'sch1', priya.id))?.followers).toBe(1);
    expect((await schoolList(net))[0].id).toBe('sch1');
    await expect(setFollow(net, priya, 'sch2', true)).rejects.toThrow();
  });

  it('picks the jobs a teacher asked for, only with real dates', () => {
    const pref = { kind: 'alert_pref', id: 'a', teacher_id: 't', followed: true, subjects: ['physics'], city: 'pune', created_at: '', updated_at: '' } as AlertPref;
    const list = [
      job('j1', '2026-12-01'),
      job('j2', '2026-12-01', { school_id: 'other', title: 'Physics PGT', subject: 'Physics' }),
      job('j3', '2026-12-01', { school_id: 'other', title: 'Physics PGT', subject: 'Physics', location: 'Delhi' }),
      job('j4', 'Just now'),
      job('j5', '2026-10-01'),
    ];
    expect(jobsFor({ ...pref }, new Set(['sch1']), list as never, '2026-11-20').map((j) => j.id)).toEqual(['j1', 'j2']);
  });

  it('emails each new job once', async () => {
    const now = new Date('2026-12-03T10:00:00Z');
    await saveAlertPref(net, priya, { followed: true }, new Date('2026-11-25T00:00:00Z'));
    await setFollow(net, priya, 'sch1', true, new Date('2026-11-25T00:00:00Z'));
    jobs.push(job('j1', '2026-12-01'), job('j0', '2026-11-01'));
    expect(await runJobAlerts(net, teachers, 'https://edcruiter.test', now)).toBe(1);
    expect(sent[0].to).toBe('priya@example.com');
    expect(sent[0].text).toContain('/jobs/j1');
    expect(sent[0].text).not.toContain('/jobs/j0');
    expect(await runJobAlerts(net, teachers, 'https://edcruiter.test', now)).toBe(0);
  });
});

describe('finding teachers', () => {
  it('finds visible pages only, and never shows contact details', async () => {
    const { teachers: found } = await searchTalent(pages, teachers, net, 'sch1', { subject: 'math', city: 'pune', open_to_work: 'true' });
    expect(found.map((t) => t.handle)).toEqual(['priya-maths']);
    expect(JSON.stringify(found)).not.toMatch(/priya@example|9876543210/);
    await savePage(pages, priya, { visibility: 'hidden' });
    expect((await searchTalent(pages, teachers, net, 'sch1', {})).teachers.map((t) => t.handle)).toEqual(['ravi-kumar']);
  });

  it('invites within the monthly limit, once per teacher a month', async () => {
    jobs.push(job('j1', '2026-12-01'));
    await setQuota(net, 'sch1', 1);
    await inviteTalent(pages, teachers, net, 'sch1', 'priya-maths', 'j1', 'We liked your page', 'https://edcruiter.test');
    expect(sent[0].to).toBe('priya@example.com');
    expect(sent[0].text).toContain('We liked your page');
    await expect(inviteTalent(pages, teachers, net, 'sch1', 'ravi-kumar', '', '', 'https://edcruiter.test')).rejects.toThrow(/used all 1/);
    await setQuota(net, 'sch1', 5);
    await expect(inviteTalent(pages, teachers, net, 'sch1', 'priya-maths', '', '', 'https://edcruiter.test')).rejects.toThrow(/already invited/);
    await expect(inviteTalent(pages, teachers, net, 'sch1', 'ravi-kumar', 'not-ours', '', 'https://edcruiter.test')).rejects.toThrow(/open vacancies/);
  });
});

describe('community', () => {
  it('posts, comments, helpful and deleting', async () => {
    const post = await createPost(net, priya, { text: 'How do you teach fractions?', group: 'subject-mathematics' });
    await addComment(net, ravi, post.id, 'With pizza slices!');
    await setHelpful(net, ravi, post.id, true);
    await setHelpful(net, ravi, post.id, true);
    let f = await feed(net, teachers, pages, ravi.id, { group: 'subject-mathematics' });
    expect(f.posts).toHaveLength(1);
    expect(f.posts[0].helpful).toBe(1);
    expect(f.posts[0].i_found_helpful).toBe(true);
    expect(f.posts[0].comments[0].text).toBe('With pizza slices!');
    expect(f.posts[0].author.handle).toBe('priya-maths');
    await expect(deleteOwn(net, ravi, 'post', post.id)).rejects.toThrow();
    await deleteOwn(net, priya, 'post', post.id);
    f = await feed(net, teachers, pages, ravi.id);
    expect(f.posts).toHaveLength(0);
    expect(await net.count('comment')).toBe(0);
    await expect(createPost(net, priya, { text: 'x', link: 'http://bad' })).rejects.toThrow();
    await expect(createPost(net, priya, { text: 'hello', group: 'nope' })).rejects.toThrow(/Group/);
  });

  it('needs a confirmed email to post', async () => {
    const asha = await teachers.createTeacher({ name: 'Asha', email: 'asha@example.com', phone: '9876543212', password_hash: 'x' });
    await expect(createPost(net, asha, { text: 'Hello everyone' })).rejects.toThrow(/Confirm your email/);
    await expect(endorse(net, pages, asha, 'priya-maths', 'Algebra', true)).rejects.toThrow(/Confirm your email/);
  });

  it('suggests and joins groups', async () => {
    expect(suggestedGroups({ subjects: ['Mathematics'], boards: ['CBSE'], location: 'Pune, Maharashtra' })).toEqual(
      expect.arrayContaining(['subject-mathematics', 'board-cbse', 'city-pune']),
    );
    await setMembership(net, priya, 'city-pune', true);
    expect(await net.count('group_member', { teacher_id: priya.id })).toBe(1);
  });

  it('a blocked teacher cannot post, and their posts leave the feed', async () => {
    await createPost(net, ravi, { text: 'Buy my notes cheap' });
    await setBlock(net, teachers, ravi.id, true, 'Selling');
    await expect(createPost(net, ravi, { text: 'Again' })).rejects.toThrow(/cannot post/);
    expect((await feed(net, teachers, pages, priya.id)).posts).toHaveLength(0);
    await setBlock(net, teachers, ravi.id, false, '');
    expect((await feed(net, teachers, pages, priya.id)).posts).toHaveLength(1);
  });

  it('reports and hides', async () => {
    const post = await createPost(net, ravi, { text: 'Rude words here' });
    await report(net, pages, { teacherId: priya.id, schoolId: '' }, { target: 'post', id: post.id, reason: 'Rude' });
    const again = await report(net, pages, { teacherId: priya.id, schoolId: '' }, { target: 'post', id: post.id, reason: 'Rude' });
    expect(await net.count('report')).toBe(1);
    await closeReport(net, pages, again.id, true, '');
    expect((await net.get('post', post.id))?.hidden).toBe(true);
    expect((await net.get('report', again.id))?.status).toBe('closed');
    expect((await feed(net, teachers, pages, priya.id)).posts).toHaveLength(0);
  });
});

describe('endorsements and recommendations', () => {
  it("endorses skills on the page only, never one's own", async () => {
    await endorse(net, pages, ravi, 'priya-maths', 'algebra', true);
    await endorse(net, pages, ravi, 'priya-maths', 'Algebra', true);
    await expect(endorse(net, pages, ravi, 'priya-maths', 'Cooking', true)).rejects.toThrow(/not on their page/);
    await expect(endorse(net, pages, priya, 'priya-maths', 'Algebra', true)).rejects.toThrow(/own page/);
    const say = await peopleSay(net, teachers, pages, priya.id, ravi.id);
    expect(say.endorsements.Algebra).toEqual({ count: 1, mine: true });
  });

  it('shows a recommendation only after the teacher accepts it', async () => {
    const text = 'Priya ran the best maths club our school ever had, and every child joined in.';
    const rec = await recommend(net, pages, ravi, { handle: 'priya-maths', relationship: 'Worked together', text });
    await expect(recommend(net, pages, ravi, { handle: 'priya-maths', relationship: 'Again', text })).rejects.toThrow(/already/);
    expect((await peopleSay(net, teachers, pages, priya.id, null)).recommendations).toHaveLength(0);
    await expect(decideRecommendation(net, ravi, rec.id, 'shown')).rejects.toThrow();
    await decideRecommendation(net, priya, rec.id, 'shown');
    const say = await peopleSay(net, teachers, pages, priya.id, null);
    expect(say.recommendations[0].author.name).toBe('Ravi Kumar');
    expect(say.recommendations[0].author.handle).toBe('ravi-kumar');
  });
});

describe('courses', () => {
  const course = {
    slug: 'Fractions Fun', title: 'Teaching fractions', summary: 'Hands-on fractions.', published: true, pass_mark: 50,
    lessons: [{ title: 'Pizza slices', video_url: 'https://youtu.be/abcdefghijk', notes: 'Cut it up.' }],
    quiz: [{ q: 'Half of 8?', options: ['2', '4'], answer: 1 }, { q: 'A quarter of 8?', options: ['2', '4'], answer: 0 }],
  };

  it('checks a course before saving', async () => {
    await expect(saveCourse(net, { ...course, quiz: [{ q: 'x', options: ['a'], answer: 0 }] })).rejects.toThrow(/two answers/);
    await expect(saveCourse(net, { ...course, lessons: [{ title: 'x', video_url: 'https://evil.example' }] })).rejects.toThrow();
    await expect(saveCourse(net, { ...course, lessons: [], published: true })).rejects.toThrow(/at least one lesson/);
  });

  it('never sends the answers, and certifies a pass once', async () => {
    const saved = await saveCourse(net, course);
    expect(saved.slug).toBe('fractions-fun');
    const view = await courseView(net, 'fractions-fun', priya.id);
    expect(JSON.stringify(view.quiz)).not.toContain('answer');
    await markLesson(net, priya, 'fractions-fun', saved.lessons[0].id, true);
    const fail = await submitQuiz(net, priya, 'fractions-fun', [0, 1]);
    expect(fail).toMatchObject({ score: 0, passed: false, certificate_id: '' });
    const pass = await submitQuiz(net, priya, 'fractions-fun', [1, 0]);
    expect(pass.passed).toBe(true);
    expect(pass.certificate_id).toMatch(/^EC-[0-9A-F]{10}$/);
    const again = await submitQuiz(net, priya, 'fractions-fun', [1, 1]);
    expect(again.certificate_id).toBe(pass.certificate_id);
    const cert = await certificate(net, teachers, pass.certificate_id);
    expect(cert).toMatchObject({ name: 'Priya Sharma', course: 'Teaching fractions', score: 100 });
    expect(await certificate(net, teachers, 'EC-0000000000')).toBeNull();
  });

  it('hides unpublished courses', async () => {
    await saveCourse(net, { ...course, published: false });
    await expect(courseView(net, 'fractions-fun', priya.id)).rejects.toThrow(/not found/);
  });
});
