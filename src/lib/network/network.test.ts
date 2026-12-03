import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { memoryFairStore, setFairStoreForTests } from '../fairs/store';
import { memoryTeacherStore } from '../teacherAccounts/memoryStore';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import { cleanHandle, cleanJobs, cleanPageInput, cleanSkills, cleanVideoUrl, completeness, handleFromName, jobDates, videoEmbedUrl } from './page';
import { badgesOf, pageOf, savePage, viewPage } from './service';
import { memoryPageStore, type PageStore } from './store';

let teachers: TeacherStore;
let pages: PageStore;
let priya: Teacher;
let ravi: Teacher;

beforeEach(async () => {
  teachers = memoryTeacherStore();
  pages = memoryPageStore();
  setFairStoreForTests(memoryFairStore());
  priya = await teachers.createTeacher({ name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543210', password_hash: 'x' });
  ravi = await teachers.createTeacher({ name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9876543211', password_hash: 'x' });
  await teachers.saveProfile({
    teacher_id: priya.id, location: 'Hyderabad', subjects: ['Mathematics'], grades: ['6-8'], boards: ['CBSE'], languages: ['English'],
    qualification: 'B.Ed', experience_band: '5 – 10 years', current_employer: 'Sloka', expected_salary_monthly: 45000, notice_period: '30 days (1 month)',
    about: 'I teach maths with games and real-life problems so every child can follow.', updated_at: new Date().toISOString(),
  });
});

afterEach(() => setFairStoreForTests(undefined));

describe('rules', () => {
  it('makes a page address from the name', () => {
    expect(handleFromName('Priya Sharma', 'a1b2')).toBe('priya-sharma-a1b2');
    expect(handleFromName('ज्योति', 'a1b2')).toBe('teacher-a1b2');
  });

  it('refuses bad or reserved addresses', () => {
    expect(cleanHandle('Priya-Maths')).toBe('priya-maths');
    expect(() => cleanHandle('ab')).toThrow();
    expect(() => cleanHandle('admin')).toThrow();
    expect(() => cleanHandle('a--b')).toThrow();
    expect(() => cleanHandle('priya!')).toThrow();
  });

  it('sorts jobs newest first and checks dates', () => {
    const jobs = cleanJobs([
      { school: 'Old School', role: 'PRT', start: '2012-06', end: '2015-03' },
      { school: 'Sloka', role: 'TGT', start: '2019-06', current: true, end: '2020-01' },
      { school: '', role: '' },
    ]);
    expect(jobs.map((j) => j.school)).toEqual(['Sloka', 'Old School']);
    expect(jobs[0].end).toBe('');
    expect(() => cleanJobs([{ school: 'X', start: '2020-01', end: '2019-01' }])).toThrow(/before the start/);
    expect(() => cleanJobs([{ role: 'TGT' }])).toThrow(/school/);
    expect(jobDates(jobs[0])).toBe('Jun 2019 – now');
  });

  it('keeps skills unique and short', () => {
    expect(cleanSkills('Phonics, phonics, Smart boards,  ')).toEqual(['Phonics', 'Smart boards']);
  });

  it('only allows video links schools can open', () => {
    expect(cleanVideoUrl('https://youtu.be/abcdefghijk')).toBe('https://youtu.be/abcdefghijk');
    expect(() => cleanVideoUrl('http://youtu.be/abcdefghijk')).toThrow();
    expect(() => cleanVideoUrl('https://evil.example.com/v')).toThrow();
    expect(videoEmbedUrl('https://www.youtube.com/watch?v=abcdefghijk')).toBe('https://www.youtube-nocookie.com/embed/abcdefghijk');
    expect(videoEmbedUrl('https://drive.google.com/file/d/1AbCdEfGhIjK/view')).toBe('https://drive.google.com/file/d/1AbCdEfGhIjK/preview');
    expect(videoEmbedUrl('https://vimeo.com/123456789')).toBe('https://player.vimeo.com/video/123456789');
  });

  it('refuses a photo that is not a picture', () => {
    expect(() => cleanPageInput({ photo: 'javascript:alert(1)' })).toThrow();
    expect(() => cleanPageInput({ photo: 'data:image/svg+xml;base64,PHN2Zz4=' })).toThrow();
    expect(cleanPageInput({ photo: 'data:image/jpeg;base64,/9j/4AAQ' }).photo).toBe('data:image/jpeg;base64,/9j/4AAQ');
  });
});

describe('pages', () => {
  it('starts hidden, with an address from the name', async () => {
    const page = await pageOf(pages, priya);
    expect(page.visibility).toBe('hidden');
    expect(page.handle).toMatch(/^priya-sharma-[0-9a-f]{4}$/);
    expect((await pageOf(pages, priya)).handle).toBe(page.handle);
  });

  it('will not give one teacher another teacher’s address', async () => {
    await savePage(pages, priya, { handle: 'priya-maths' });
    await expect(savePage(pages, ravi, { handle: 'priya-maths' })).rejects.toThrow(/taken/);
  });

  it('shows a page only to who the teacher chose', async () => {
    await savePage(pages, priya, { handle: 'priya-maths', headline: 'Maths teacher' });
    const anyone = { school: false };
    const school = { school: true };
    const owner = { school: false, teacherId: priya.id };
    const other = { school: false, teacherId: ravi.id };

    expect(await viewPage(pages, teachers, 'priya-maths', anyone)).toBeNull();
    expect(await viewPage(pages, teachers, 'priya-maths', school)).toBeNull();
    expect(await viewPage(pages, teachers, 'priya-maths', other)).toBeNull();
    expect((await viewPage(pages, teachers, 'priya-maths', owner))?.name).toBe('Priya Sharma');

    await savePage(pages, priya, { visibility: 'schools' });
    expect(await viewPage(pages, teachers, 'priya-maths', anyone)).toBeNull();
    expect((await viewPage(pages, teachers, 'priya-maths', school))?.headline).toBe('Maths teacher');

    await savePage(pages, priya, { visibility: 'public' });
    const pub = await viewPage(pages, teachers, 'PRIYA-MATHS', anyone);
    expect(pub?.subjects).toEqual(['Mathematics']);
  });

  it('never shows contact details, and salary only to schools', async () => {
    await savePage(pages, priya, { handle: 'priya-maths', visibility: 'public' });
    const pub = await viewPage(pages, teachers, 'priya-maths', { school: false });
    const text = JSON.stringify(pub);
    expect(text).not.toContain('priya@example.com');
    expect(text).not.toContain('9876543210');
    expect(pub?.expected_salary_monthly).toBeUndefined();
    const forSchool = await viewPage(pages, teachers, 'priya-maths', { school: true });
    expect(forSchool?.expected_salary_monthly).toBe(45000);
    expect(JSON.stringify(forSchool)).not.toContain('priya@example.com');
  });

  it('disappears with the account', async () => {
    await savePage(pages, priya, { handle: 'priya-maths', visibility: 'public' });
    await teachers.deleteTeacher(priya.id);
    expect(await viewPage(pages, teachers, 'priya-maths', { school: true })).toBeNull();
  });

  it('counts how complete a page is', async () => {
    const empty = await pageOf(pages, ravi);
    const none = completeness(empty, { location: '', subjects: [], grades: [], boards: [], qualification: '', about: '' });
    expect(none.percent).toBe(0);
    expect(none.next[0]).toMatch(/photo/);
    const page = await savePage(pages, priya, {
      headline: 'Maths teacher, CBSE, 8 years',
      experience: [{ school: 'Sloka', role: 'TGT', start: '2019-06', current: true }],
      education: [{ degree: 'B.Ed', institution: 'OU', year: '2015' }],
      skills: 'Games, Phonics, Smart boards',
    });
    const profile = (await teachers.getProfile(priya.id))!;
    expect(completeness(page, profile).percent).toBe(80);
  });

  it('gives badges only for what Edcruiter checked', async () => {
    const { getFairStore } = await import('../fairs/store');
    await getFairStore()!.insert({
      kind: 'career', id: 'career_f_1', fair_id: 'f', teacher_id: priya.id, practice_open: [], practice: [],
      tests: [
        { started_at: '', finished_at: '', subject: 'Mathematics', answers: [], score: 80 },
        { started_at: '', finished_at: '', subject: 'Science', answers: [], score: 40 },
      ],
      cv: [],
    });
    const badges = await badgesOf({ ...priya, email_verified_at: new Date().toISOString() });
    expect(badges.map((b) => b.label)).toEqual(['Email verified', 'Mathematics test passed (80%)']);
  });
});
