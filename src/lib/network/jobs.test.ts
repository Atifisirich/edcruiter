import { beforeEach, describe, expect, it, vi } from 'vitest';

const jobs: Record<string, unknown>[] = [];

vi.mock('../db', () => ({
  db: {
    getSchoolById: (id: string) => ({ sch1: { id: 'sch1', name: 'Sunrise School', status: 'active', logo_url: '' }, sch2: { id: 'sch2', name: 'Hill School', status: 'active', logo_url: '' } } as Record<string, unknown>)[id],
    getPublicJobs: () => jobs.filter((j) => j.status === 'active'),
    getJobById: (id: string) => jobs.find((j) => j.id === id),
    getJobsBySchool: (id: string) => jobs.filter((j) => j.school_id === id),
  },
}));

import { memoryTeacherStore } from '../teacherAccounts/memoryStore';
import type { Teacher, TeacherStore } from '../teacherAccounts/types';
import { boostClicked, boostJob, MAX_ACTIVE_BOOSTS, promotedFor, saveJob, schoolBoosts, stopBoost, teacherJobs } from './jobs';
import { memoryNetworkStore } from './records';
import type { NetworkStore } from './types';

let teachers: TeacherStore;
let net: NetworkStore;
let priya: Teacher;
const now = new Date('2026-12-03T10:00:00Z');

const job = (id: string, school: string, title: string, subject: string, location: string, posted = '2026-12-01') => ({
  id, school_id: school, school_name: school === 'sch1' ? 'Sunrise School' : 'Hill School', title, subject, segment: '', board: 'CBSE',
  location, branch: '', experience_required: '', salary_range: '', posted_date: posted, description: '', status: 'active',
});

beforeEach(async () => {
  jobs.length = 0;
  jobs.push(
    job('j1', 'sch1', 'Maths TGT', 'Mathematics', 'Pune'),
    job('j2', 'sch2', 'English PRT', 'English', 'Delhi', '2026-12-02'),
    job('j3', 'sch2', 'Physics PGT', 'Physics', 'Pune'),
    job('j4', 'sch1', 'Art teacher', 'Art', 'Mumbai'),
  );
  teachers = memoryTeacherStore();
  net = memoryNetworkStore();
  priya = await teachers.createTeacher({ name: 'Priya Sharma', email: 'priya@example.com', phone: '9876543210', password_hash: 'x' });
  await teachers.saveProfile({
    teacher_id: priya.id, location: 'Pune, Maharashtra', subjects: ['Mathematics'], grades: [], boards: [], languages: [], qualification: '',
    experience_band: '', current_employer: '', expected_salary_monthly: null, notice_period: '', about: '', updated_at: now.toISOString(),
  });
});

describe('jobs for teachers', () => {
  it('puts jobs that suit the teacher first, searches, and saves', async () => {
    const all = await teacherJobs(net, teachers, priya.id, {}, now);
    expect(all.for_you[0].id).toBe('j1');
    expect(all.for_you.map((j) => j.id)).not.toContain('j4');
    expect(all.results.map((j) => j.id)[0]).toBe('j2');
    const found = await teacherJobs(net, teachers, priya.id, { subject: 'phys', city: 'pune' }, now);
    expect(found.results.map((j) => j.id)).toEqual(['j3']);
    expect(found.for_you).toEqual([]);
    await saveJob(net, priya, 'j2', true);
    const saved = await teacherJobs(net, teachers, priya.id, { saved: '1' }, now);
    expect(saved.results.map((j) => [j.id, j.saved])).toEqual([['j2', true]]);
    await saveJob(net, priya, 'j2', false);
    expect((await teacherJobs(net, teachers, priya.id, { saved: '1' }, now)).results).toEqual([]);
    await expect(saveJob(net, priya, 'nope', true)).rejects.toThrow(/not found/);
  });
});

describe('boosts', () => {
  it('a school boosts its own open jobs, two at a time, and sees views and clicks', async () => {
    await expect(boostJob(net, 'sch2', 'j1', now)).rejects.toThrow(/not found/);
    await boostJob(net, 'sch1', 'j1', now);
    await boostJob(net, 'sch1', 'j4', now);
    expect(MAX_ACTIVE_BOOSTS).toBe(2);
    jobs.push(job('j5', 'sch1', 'Music teacher', 'Music', 'Pune'));
    await expect(boostJob(net, 'sch1', 'j5', now)).rejects.toThrow(/2 jobs at a time/);

    const shown = await promotedFor(net, teachers, priya.id, 1, now);
    expect(shown[0]).toMatchObject({ id: 'j1', promoted: true });
    await boostClicked(net, 'j1');
    const mine = await schoolBoosts(net, 'sch1', now);
    expect(mine.rows.find((r) => r.job_id === 'j1')?.boost).toMatchObject({ active: true, views: 1, clicks: 1 });

    await stopBoost(net, 'sch1', 'j4', now);
    expect((await schoolBoosts(net, 'sch1', now)).active).toBe(1);
    expect((await promotedFor(net, teachers, priya.id, 5, now)).map((j) => j.id)).toEqual(['j1']);
    // After 7 days it ends by itself.
    expect(await promotedFor(net, teachers, priya.id, 5, new Date('2026-12-11T00:00:00Z'))).toEqual([]);
  });

  it('a closed job cannot be boosted and stops showing', async () => {
    await boostJob(net, 'sch1', 'j1', now);
    jobs[0].status = 'closed';
    expect(await promotedFor(net, teachers, priya.id, 5, now)).toEqual([]);
    await expect(boostJob(net, 'sch1', 'j1', now)).rejects.toThrow(/Only an open job/);
  });
});
