import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STEPS,
  MAX_STEPS,
  cleanFileUrl,
  cleanSteps,
  completeStep,
  dueAt,
  ensureOnboardingStarted,
  progress,
  startOnboarding,
  statusOf,
  undoStep,
  updateStep,
} from './onboarding';

const by = { id: 'u1', name: 'Asha' };
const JOINED = '2026-06-01T04:30:00.000Z'; // 10 am in India, 1 June

describe('cleanSteps', () => {
  it('fixes owner, due days, capture and long titles', () => {
    const steps = cleanSteps({
      steps: [
        { title: '  Give   school email  ', owner: 'it team', due_days: '2.6', capture: 'text', capture_label: 'Email' },
        { title: 'x'.repeat(200), owner: 'Finance', due_days: 500, capture: 'photo' },
        { title: 'ID card', owner: 'nobody', due_days: -3, capture: 'file', capture_label: 'Photo' },
      ],
    });
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatchObject({ title: 'Give school email', owner: 'IT', due_days: 3, capture: 'text', capture_label: 'Email' });
    expect(steps[1].title).toHaveLength(80);
    expect(steps[1]).toMatchObject({ owner: 'ACCOUNTS', due_days: 90, capture: 'none' });
    expect(steps[1].capture_label).toBeUndefined();
    expect(steps[2]).toMatchObject({ owner: 'OTHER', due_days: 0, capture: 'file' });
  });

  it('drops empty and repeated titles, keeps good ids, caps at 20', () => {
    const steps = cleanSteps([{ title: '' }, { id: 'a', title: 'One' }, { id: 'a', title: 'Two' }, { title: 'one' }, null, 'x']);
    expect(steps.map((s) => s.title)).toEqual(['One', 'Two']);
    expect(steps[0].id).toBe('a');
    expect(steps[1].id).not.toBe('a');
    expect(cleanSteps(Array.from({ length: 30 }, (_, i) => ({ title: `Step ${i}` })))).toHaveLength(MAX_STEPS);
    expect(cleanSteps('nonsense')).toEqual([]);
  });

  it('keeps the default checklist as it is', () => {
    expect(cleanSteps(DEFAULT_STEPS)).toEqual(DEFAULT_STEPS);
  });
});

describe('starting and ticking', () => {
  it('counts due dates from the joining day, to the end of that day in India', () => {
    expect(dueAt(JOINED, 0)).toBe('2026-06-01T18:29:59.000Z');
    expect(dueAt(JOINED, 3)).toBe('2026-06-04T18:29:59.000Z');
    const onb = startOnboarding({ steps: DEFAULT_STEPS }, JOINED, '2026-06-01T05:00:00.000Z');
    expect(onb.steps).toHaveLength(DEFAULT_STEPS.length);
    expect(onb.started_at).toBe('2026-06-01T05:00:00.000Z');
  });

  it('only starts for a joined teacher without one, when the school has a checklist', () => {
    const school = { onboarding_template: { steps: DEFAULT_STEPS, updated_at: JOINED } };
    expect(ensureOnboardingStarted({ joined_at: JOINED }, school)).not.toBeNull();
    expect(ensureOnboardingStarted({}, school)).toBeNull();
    expect(ensureOnboardingStarted({ joined_at: JOINED }, {})).toBeNull();
    expect(ensureOnboardingStarted({ joined_at: JOINED, onboarding: startOnboarding(school.onboarding_template, JOINED) }, school)).toBeNull();
  });

  it('ticks, records, finishes and undoes', () => {
    const steps = cleanSteps([{ id: 'a', title: 'Email', capture: 'text' }, { id: 'b', title: 'ID card', due_days: 2 }]);
    let onb = startOnboarding({ steps }, JOINED);
    expect(statusOf({ onboarding: onb })).toBe('in_progress');
    expect(progress(onb, '2026-06-02T10:00:00.000Z')).toEqual({ done: 0, total: 2, overdue: 1, percent: 0, onboarded: false });

    onb = completeStep(onb, 'a', by, '2026-06-02T10:00:00.000Z', { value: ' asha@school.in ' })!;
    expect(onb.steps[0]).toMatchObject({ done_by: by, done_at: '2026-06-02T10:00:00.000Z', value: 'asha@school.in' });
    expect(onb.completed_at).toBeUndefined();

    onb = completeStep(onb, 'b', by, '2026-06-03T10:00:00.000Z')!;
    expect(onb.completed_at).toBe('2026-06-03T10:00:00.000Z');
    expect(statusOf({ onboarding: onb })).toBe('onboarded');
    expect(progress(onb)).toMatchObject({ done: 2, percent: 100, onboarded: true, overdue: 0 });

    onb = undoStep(onb, 'b')!;
    expect(onb.completed_at).toBeUndefined();
    expect(onb.steps[1].done_at).toBeUndefined();
    expect(onb.steps[0].value).toBe('asha@school.in');

    onb = updateStep(onb, 'a', { note: 'Given on day one', value: '' })!;
    expect(onb.steps[0].note).toBe('Given on day one');
    expect(onb.steps[0].value).toBeUndefined();
    expect(completeStep(onb, 'zzz', by)).toBeNull();
    expect(statusOf({})).toBe('not_started');
  });

  it('accepts only our uploads or web links as files', () => {
    expect(cleanFileUrl('/api/media/onb_1_abc.pdf')).toBe('/api/media/onb_1_abc.pdf');
    expect(cleanFileUrl('https://drive.google.com/x')).toBe('https://drive.google.com/x');
    expect(cleanFileUrl('javascript:alert(1)')).toBe('');
    expect(cleanFileUrl('/api/media/../secret')).toBe('');
  });
});
