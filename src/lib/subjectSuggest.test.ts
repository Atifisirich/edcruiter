import { describe, expect, it } from 'vitest';
import { subjectListFor } from './subjectCatalog';
import { countBySource, suggestAll, suggestFor } from './subjectSuggest';

const list = subjectListFor();
const base = { id: 'c1', name: 'Asha', applied_subject: 'Not stated' };

describe('suggestFor', () => {
  it('takes the subject of the vacancy as a high-confidence suggestion', () => {
    const s = suggestFor({ ...base, vacancy_subject: 'Physics' }, list);
    expect(s).toMatchObject({ subject: 'Physics', source: 'vacancy', confidence: 'high' });
  });
  it('ignores a general vacancy', () => {
    expect(suggestFor({ ...base, vacancy_subject: 'General' }, list)).toBeNull();
  });
  it('reads one subject out of the qualification', () => {
    expect(suggestFor({ ...base, qualification: 'M.Sc Chemistry, B.Ed' }, list)).toMatchObject({ subject: 'Chemistry', source: 'qualification', confidence: 'medium' });
  });
  it('is unsure when the CV names several subjects', () => {
    expect(suggestFor({ ...base, resume_text: 'I teach Physics and Chemistry and Biology.' }, list)).toBeNull();
  });
  it('trusts the top of a CV more than a passing mention', () => {
    const top = suggestFor({ ...base, resume_text: 'Physics teacher. ' + 'x '.repeat(400) }, list);
    expect(top).toMatchObject({ subject: 'Physics', confidence: 'medium' });
    const late = suggestFor({ ...base, resume_text: 'x '.repeat(400) + ' I once taught Hindi.' }, list);
    expect(late).toMatchObject({ subject: 'Hindi', confidence: 'low' });
  });
  it('raises confidence when two sources agree and lowers it when they disagree', () => {
    expect(suggestFor({ ...base, qualification: 'B.Sc Biology', resume_text: 'Biology teacher' }, list)?.confidence).toBe('high');
    const mixed = suggestFor({ ...base, qualification: 'B.Sc Biology', call_texts: ['I teach Hindi'] }, list);
    expect(mixed?.confidence).toBe('low');
    expect(mixed?.other).toEqual(['Hindi']);
  });
  it('uses the screening call as a last, low-confidence source', () => {
    expect(suggestFor({ ...base, call_texts: ['I mainly teach English to class 8'] }, list)).toMatchObject({ subject: 'English', source: 'screening_call', confidence: 'low' });
  });
});

describe('suggestAll', () => {
  it('skips people who already have a subject and counts those with no suggestion', () => {
    const r = suggestAll([
      { ...base, vacancy_subject: 'Hindi' },
      { id: 'c2', name: 'Ravi', applied_subject: 'Physics' },
      { id: 'c3', name: 'Meena', applied_subject: 'General' },
    ], list);
    expect(r.total).toBe(2);
    expect(r.without).toBe(1);
    expect(countBySource(r.suggestions).vacancy).toBe(1);
  });
});
