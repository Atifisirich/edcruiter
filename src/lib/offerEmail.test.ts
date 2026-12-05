import { describe, expect, it } from 'vitest';
import { offerEmailContent } from './offerEmail';
import { STANDARD_LETTER } from './offerTemplates';
import type { OfferLetterDetails, SentOfferLetter } from './types';

const details: OfferLetterDetails = {
  candidate_id: 'cand_ab12', candidate_name: 'Asha Reddy', candidate_email: 'asha@mail.com', candidate_phone: '9', school_id: 's1', school_name: 'Green Valley <School>',
  designation: 'Teacher – English', subject: 'English', grade_segment: 'Grades 1 to 5', branch_name: 'Main campus', branch_location: 'Hyderabad',
  annual_ctc: '₹4,20,000', monthly_salary: '₹35,000', probation_period: '', notice_period: '', joining_date: '1 January 2027',
  reporting_authority: 'Mrs Rao', issue_date: '4 December 2026',
};
const sender = { fromName: 'Priya at Green Valley', replyTo: 'priya@greenvalley.in' };

describe('the offer email', () => {
  it('carries the letterhead, the school letter, the reply link and where replies go', () => {
    const letter: SentOfferLetter = { template_name: 'Primary', details, text: 'Dear Asha Reddy,\n\nWelcome & congratulations.', sent_at: '', sent_by: 'Priya' };
    const e = offerEmailContent({ letter, offerUrl: 'https://edcruiter.com/offer/tok', logoUrl: 'https://edcruiter.com/api/schools/s1/logo?v=1', sender });
    expect(e.subject).toBe('Offer letter from Green Valley <School>: Teacher – English');
    expect(e.html).toContain('<img src="https://edcruiter.com/api/schools/s1/logo?v=1"');
    expect(e.html).toContain('Green Valley &lt;School&gt;');
    expect(e.html).toContain('Welcome &amp; congratulations.');
    expect(e.html).toContain('href="https://edcruiter.com/offer/tok"');
    expect(e.html).toContain('EDCRUITER/OFFER/2026/AB12');
    expect(e.text).toContain('It goes to priya@greenvalley.in');
    expect(e.text).not.toMatch(/\{[a-z_]+\}/);
  });
  it('writes out the standard letter, and leaves the logo out when there is none', () => {
    const letter: SentOfferLetter = { template_name: STANDARD_LETTER, details, sent_at: '', sent_by: 'Priya' };
    const e = offerEmailContent({ letter, offerUrl: 'https://x/offer/t', logoUrl: '', sender: { fromName: 'HR at GV', replyTo: '' } });
    expect(e.text).toContain('Your salary will be ₹35,000 a month (₹4,20,000 a year)');
    expect(e.text).toContain('Your joining date is 1 January 2027.');
    expect(e.html).not.toContain('<img');
    expect(e.text).toContain('please contact Green Valley <School>');
  });
});
