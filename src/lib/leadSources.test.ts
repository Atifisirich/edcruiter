import { describe, expect, it } from 'vitest';
import { applyLink, cleanToken, kindOf, leadFromMetaFields, makeToken, sourceFromText, sourceName, sourceStats } from './leadSources';
import type { Candidate } from './types';

const base = { status: 'in_progress', current_stage_key: 'identity_verification' } as unknown as Candidate;
const cand = (o: Partial<Candidate>): Candidate => ({ ...base, ...o } as Candidate);

describe('lead sources', () => {
  it('maps kinds to a stored source', () => {
    expect(kindOf('naukri').source).toBe('job_portal');
    expect(kindOf('instagram_ad').source).toBe('meta_ads');
    expect(kindOf('nonsense').key).toBe('other');
  });
  it('makes short tokens that pass cleaning', () => {
    const t = makeToken();
    expect(t).toHaveLength(8);
    expect(cleanToken(t)).toBe(t);
    expect(cleanToken('bad token!')).toBe('');
    expect(cleanToken(undefined)).toBe('');
  });
  it('reads a source from free text', () => {
    expect(sourceFromText('Naukri').source).toBe('job_portal');
    expect(sourceFromText('Google Ads form').source).toBe('google_ads');
    expect(sourceFromText('').label).toBe('Inbound lead');
  });
  it('builds the link', () => {
    expect(applyLink('https://x.in/', 'abc12345', 'job_1')).toBe('https://x.in/api/lead-sources/go?t=abc12345&job=job_1');
  });
  it('maps Meta form fields', () => {
    const r = leadFromMetaFields([
      { name: 'full_name', values: ['Asha Rao'] },
      { name: 'phone_number', values: ['+919876543210'] },
      { name: 'email', values: ['A@B.com'] },
      { name: 'which_subject_do_you_teach?', values: ['maths'] },
      { name: 'city', values: ['Hyderabad'] },
    ]);
    expect(r).toMatchObject({ name: 'Asha Rao', email: 'a@b.com', phone: '+919876543210', subject: 'maths' });
    expect(r.answers.map((a) => a.q)).toContain('City');
  });
  it('names and counts by source', () => {
    expect(sourceName(cand({ source: 'job_portal', source_label: 'Naukri' }))).toBe('Naukri');
    expect(sourceName(cand({}))).toBe('Not recorded');
    const rows = sourceStats([
      cand({ source: 'job_portal', source_label: 'Naukri', joined_at: '2026-01-01' }),
      cand({ source: 'job_portal', source_label: 'Naukri' }),
      cand({ source: 'meta_ads', lead: { list_id: 'l', status: 'waiting', updated_at: '' } as Candidate['lead'] }),
    ]);
    const naukri = rows.find((r) => r.name === 'Naukri')!;
    expect(naukri).toMatchObject({ candidates: 2, joined: 1, joinedPercent: 50 });
    expect(rows.find((r) => r.name === 'Facebook / Instagram ads')!.leads).toBe(1);
  });
});
