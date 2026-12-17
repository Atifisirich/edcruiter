import { describe, expect, it } from 'vitest';
import type { Candidate, PublicVacancy } from './types';
import { averageDaysToHire, breakdown, buildFunnel, buildHiringDashboard, candidatesInRange, weeklyTrend } from './hiringDashboard';

const NOW = new Date('2026-12-16T10:00:00');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const cand = (o: Partial<Candidate>): Candidate => ({
  id: Math.random().toString(36).slice(2),
  status: 'in_progress',
  shortlist_status: 'pending',
  current_stage_key: 'identity_verification',
  stages_completed: 0,
  created_at: daysAgo(2),
  ...o,
} as unknown as Candidate);

const job = (o: Partial<PublicVacancy>): PublicVacancy => ({ id: 'j1', title: 'Maths teacher', subject: 'Maths', branch: 'Manneguda', status: 'active', openings: 2, ...o } as PublicVacancy);

describe('range', () => {
  it('keeps only candidates inside the period and leaves out leads', () => {
    const list = [cand({ created_at: daysAgo(3) }), cand({ created_at: daysAgo(40) }), cand({ created_at: daysAgo(1), lead: { status: 'new' } as never })];
    expect(candidatesInRange(list, '7', NOW)).toHaveLength(1);
    expect(candidatesInRange(list, '30', NOW)).toHaveLength(1);
    expect(candidatesInRange(list, 'all', NOW)).toHaveLength(2);
  });
});

describe('funnel', () => {
  it('counts each step and the drop-off from the step before', () => {
    const list = [
      cand({}),
      cand({ stages_completed: 5 }),
      cand({ stages_completed: 5, shortlist_status: 'shortlisted' }),
      cand({ stages_completed: 5, selected_at: daysAgo(1), offer_letter_sent_at: daysAgo(1) }),
    ];
    const f = buildFunnel(list);
    expect(f.map((s) => s.count)).toEqual([4, 3, 2, 1, 1, 0]);
    expect(f[0].dropOffPercent).toBeNull();
    expect(f[1].dropOffPercent).toBe(25);
    expect(f[2].dropOffPercent).toBe(33);
    expect(f[4].dropOffPercent).toBe(0);
    expect(f[5].dropOffPercent).toBe(100);
  });

  it('never shows a later step bigger than an earlier one', () => {
    const f = buildFunnel([cand({ joined_at: daysAgo(0) })]);
    expect(f.map((s) => s.count)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('is empty-safe', () => {
    expect(buildFunnel([]).every((s) => s.count === 0 && (s.dropOffPercent ?? 0) === 0)).toBe(true);
  });
});

describe('time to hire', () => {
  it('averages days from applying to joining', () => {
    expect(averageDaysToHire([cand({ created_at: daysAgo(20), joined_at: daysAgo(10) }), cand({ created_at: daysAgo(30), joined_at: daysAgo(10) })])).toBe(15);
    expect(averageDaysToHire([cand({})])).toBeNull();
  });
});

describe('breakdown', () => {
  it('sorts by count and folds the tail', () => {
    const labels = 'aaabbc'.split('').map((l) => ({ key: l, label: l }));
    const rows = breakdown(labels, 2);
    expect(rows.map((r) => r.label)).toEqual(['a', '2 others']);
    expect(rows[0].percent).toBe(50);
    expect(breakdown(labels, 6).map((r) => r.count)).toEqual([3, 2, 1]);
  });
});

describe('weekly trend', () => {
  it('keeps empty weeks and ends on the current week', () => {
    const t = weeklyTrend([cand({ created_at: daysAgo(1) })], '30', NOW);
    expect(t.length).toBeGreaterThanOrEqual(5);
    expect(t[t.length - 1].count).toBe(1);
    expect(t.reduce((n, p) => n + p.count, 0)).toBe(1);
  });
});

describe('dashboard', () => {
  it('builds headline, source, subject and campus rows', () => {
    const d = buildHiringDashboard({
      range: '30',
      now: NOW,
      jobs: [job({}), job({ id: 'j2', status: 'closed', openings: 1 })],
      candidates: [
        cand({ job_id: 'j1', applied_subject: 'Maths', source: 'meta_ads' }),
        cand({ job_id: 'j1', applied_subject: 'Maths', source: 'meta_ads', stages_completed: 5, shortlist_status: 'shortlisted' }),
        cand({ applied_subject: 'Physics', source: 'referral', created_at: daysAgo(25), joined_at: daysAgo(5) }),
      ],
    });
    expect(d.total).toBe(3);
    expect(d.headline).toMatchObject({ openVacancies: 1, openPlaces: 2, joined: 1, avgDaysToHire: 20 });
    expect(d.headline.inPipeline).toBe(2);
    expect(d.bySource[0]).toMatchObject({ label: 'Facebook and Instagram ads', count: 2 });
    expect(d.bySubject[0]).toMatchObject({ label: 'Maths', count: 2 });
    expect(d.byCampus.find((r) => r.label === 'Manneguda')?.count).toBe(2);
    expect(d.byVacancy[0].href).toContain('job=j1');
  });
});
