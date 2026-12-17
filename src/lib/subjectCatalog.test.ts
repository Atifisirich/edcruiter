import { describe, expect, it } from 'vitest';
import { addSubject, isUnresolvedSubject, matchSubject, ownSubjects, subjectListFor, suggestSubject } from './subjectCatalog';

describe('which subjects count as chosen', () => {
  it('treats General, All subjects and blank as not chosen', () => {
    for (const s of ['General', ' general ', 'All subjects', 'ALL', '', undefined]) expect(isUnresolvedSubject(s)).toBe(true);
  });

  it('keeps real subjects, including General Knowledge and General Science', () => {
    for (const s of ['General Knowledge', 'general science', 'Biology', 'Telugu']) expect(isUnresolvedSubject(s)).toBe(false);
  });
});

describe('cleaning the subject a CV or sheet gave', () => {
  const list = subjectListFor();

  it('finds the subject inside a job-title style value', () => {
    expect(matchSubject('physics_teacher', list)).toBe('Physics');
    expect(matchSubject('primary_english_teacher', list)).toBe('English');
    expect(matchSubject('mathematics_facilitator', list)).toBe('Mathematics');
    expect(matchSubject('Maths', list)).toBe('Mathematics');
  });

  it('gives nothing for a placeholder or something it does not know', () => {
    expect(matchSubject('General', list)).toBe('');
    expect(matchSubject('All subjects', list)).toBe('');
    expect(matchSubject('Underwater basket weaving', list)).toBe('');
  });
});

describe('the school\'s subject list', () => {
  it('adds its own subjects once and never lists General', () => {
    const list = subjectListFor(['All subjects', 'Sanskrit', 'maths', 'General']);
    expect(list).toContain('Sanskrit');
    expect(list.filter((s) => /^math/i.test(s))).toEqual(['Mathematics']);
    expect(list.some((s) => /^(general|all subjects)$/i.test(s))).toBe(false);
    expect(ownSubjects(['All subjects', 'Sanskrit'])).toEqual(['Sanskrit']);
  });

  it('accepts a new subject, recognises one it already has, and refuses the placeholders', () => {
    expect(addSubject([], 'Sanskrit')).toEqual({ ok: true, subject: 'Sanskrit', existed: false });
    expect(addSubject([], 'maths')).toEqual({ ok: true, subject: 'Mathematics', existed: true });
    expect(addSubject([], 'General').ok).toBe(false);
    expect(addSubject([], 'A').ok).toBe(false);
    expect(addSubject([], '<script>').ok).toBe(false);
  });
});

describe('suggesting a subject from what a teacher said', () => {
  const list = subjectListFor();
  it('names one subject only when the words point to one', () => {
    expect(suggestSubject(['I have taught maths to grade 8 for six years.'], list)).toBe('Mathematics');
    expect(suggestSubject(['I teach English and Hindi.'], list)).toBeNull();
    expect(suggestSubject(['I love teaching children.'], list)).toBeNull();
  });
});
