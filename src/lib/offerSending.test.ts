import { describe, expect, it } from 'vitest';
import { offerSender, parseOfferEmailSetting, parseSendChoices, sendHistory, sendLine, sendRecord, sendTime } from './offerSending';
import type { School } from './types';

const school = { name: 'Green Valley School', primary_contact: { name: 'Mrs Rao', email: 'office@greenvalley.in', phone: '' } } as Pick<School, 'name' | 'primary_contact'>;
const priya = { name: 'Priya Sharma', email: 'priya@greenvalley.in' };

describe('who an emailed offer comes from', () => {
  it('is the HR person who sends it, with replies to them, unless the admin chose otherwise', () => {
    expect(offerSender(undefined, priya, school)).toEqual({ fromName: 'Priya Sharma at Green Valley School', replyTo: 'priya@greenvalley.in' });
    expect(offerSender({ sender: 'hr_person' }, priya, school).replyTo).toBe('priya@greenvalley.in');
  });
  it('is one school address when the admin set one', () => {
    expect(offerSender({ sender: 'school_address', address: 'hr@greenvalley.in', name: 'HR team' }, priya, school))
      .toEqual({ fromName: 'HR team at Green Valley School', replyTo: 'hr@greenvalley.in' });
    expect(offerSender({ sender: 'school_address', address: 'hr@greenvalley.in' }, priya, school).fromName).toBe('HR at Green Valley School');
  });
  it('falls back to the school contact, and says so, when the HR login email cannot receive replies', () => {
    const r = offerSender(undefined, { name: 'Priya', email: 'priya@lead.local' }, school);
    expect(r.replyTo).toBe('office@greenvalley.in');
    expect(r.note).toMatch(/office@greenvalley\.in/);
    expect(offerSender(undefined, { name: 'Priya', email: '' }, { ...school, primary_contact: { ...school.primary_contact, email: '' } }).replyTo).toBe('');
  });
  it('keeps a long name short enough for the inbox', () => {
    const long = { name: 'Priyadarshini Venkataraman Subramaniam', email: 'p@x.in' };
    expect(offerSender(undefined, long, { ...school, name: 'Delhi Public School International Campus' }).fromName).toBe('Priyadarshini at Delhi Public School International Campus');
  });
});

describe('the admin setting', () => {
  it('needs a real address for one school address', () => {
    expect(parseOfferEmailSetting({ sender: 'school_address', address: 'nope' }, 'Admin').ok).toBe(false);
    expect(parseOfferEmailSetting({ sender: 'school_address', address: 'hr@x.local' }, 'Admin').ok).toBe(false);
    expect(parseOfferEmailSetting({ sender: 'whoever' }, 'Admin').ok).toBe(false);
    const ok = parseOfferEmailSetting({ sender: 'school_address', address: ' HR@School.com ', name: 'HR <team>' }, 'Admin', '2026-12-04T00:00:00Z');
    expect(ok.ok && ok.setting).toEqual({ sender: 'school_address', address: 'hr@school.com', name: 'HR team', updated_by: 'Admin', updated_at: '2026-12-04T00:00:00Z' });
    const hr = parseOfferEmailSetting({ sender: 'hr_person', address: 'kept@nowhere.com' }, 'Admin');
    expect(hr.ok && hr.setting.address).toBeUndefined();
  });
});

describe('how the offer goes to the teacher', () => {
  const teacher = { email: 'asha@mail.com', phone: '+91 98765 43210' };
  it('needs at least one way', () => {
    expect(parseSendChoices([], teacher).ok).toBe(false);
    expect(parseSendChoices(undefined, teacher).ok).toBe(false);
    expect(parseSendChoices([{ channel: 'pigeon' }], teacher).ok).toBe(false);
  });
  it('uses the teacher email and phone unless others are typed', () => {
    const r = parseSendChoices([{ channel: 'app_email' }, { channel: 'whatsapp' }, { channel: 'in_person' }, { channel: 'app_email' }], teacher);
    expect(r.ok && r.choices).toEqual([{ channel: 'app_email', to: 'asha@mail.com' }, { channel: 'whatsapp', to: '+919876543210' }, { channel: 'in_person' }]);
    const typed = parseSendChoices([{ channel: 'own_email', to: 'Other@Mail.com' }], teacher);
    expect(typed.ok && typed.choices[0].to).toBe('other@mail.com');
  });
  it('refuses a placeholder or a wrong address, and asks how for another way', () => {
    expect(parseSendChoices([{ channel: 'app_email' }], { email: 'lead_1@lead.local' }).ok).toBe(false);
    expect(parseSendChoices([{ channel: 'app_email', to: 'not an email' }], teacher).ok).toBe(false);
    expect(parseSendChoices([{ channel: 'whatsapp', to: '123' }], teacher).ok).toBe(false);
    expect(parseSendChoices([{ channel: 'other' }], teacher).ok).toBe(false);
    const other = parseSendChoices([{ channel: 'other', note: 'By post' }], teacher);
    expect(other.ok && other.choices[0]).toEqual({ channel: 'other', note: 'By post' });
  });
});

describe('the line kept for each send', () => {
  const by = { id: 'u1', name: 'Priya' };
  const at = '2026-12-04T09:40:00.000Z'; // 3:10 pm in India
  it('says how, to where, by whom and when', () => {
    const sender = offerSender(undefined, priya, school);
    const r = sendRecord({ channel: 'app_email', to: 'x@y.com' }, by, at, sender);
    expect(r).toEqual({ channel: 'app_email', at, by_id: 'u1', by_name: 'Priya', to: 'x@y.com', from_name: 'Priya Sharma at Green Valley School', reply_to: 'priya@greenvalley.in' });
    expect(sendTime(at)).toBe('4 Dec, 3:10 pm');
    expect(sendLine(r)).toBe('Sent by email to x@y.com by Priya on 4 Dec, 3:10 pm');
    expect(sendLine(sendRecord({ channel: 'whatsapp', to: '+919876543210' }, by, at))).toBe('Sent on WhatsApp to +919876543210 by Priya on 4 Dec, 3:10 pm');
    expect(sendLine(sendRecord({ channel: 'in_person' }, by, at))).toBe('Handed over / printed by Priya on 4 Dec, 3:10 pm');
    expect(sendLine(sendRecord({ channel: 'other', note: 'By post' }, by, at))).toBe('Sent another way (By post) by Priya on 4 Dec, 3:10 pm');
    expect(sendRecord({ channel: 'whatsapp', to: '9' }, by, at, sender).from_name).toBeUndefined();
  });
  it('keeps old offers, with no record of how, readable', () => {
    expect(sendHistory({})).toEqual([]);
    expect(sendHistory({ offer_letter_sent_at: at, offer_letter: { sent_by: 'Priya' } })).toEqual(['Marked sent by Priya on 4 Dec, 3:10 pm. How it was sent was not recorded.']);
    const later = sendRecord({ channel: 'in_person' }, by, '2026-12-05T04:30:00.000Z');
    const first = sendRecord({ channel: 'app_email', to: 'x@y.com' }, by, at);
    expect(sendHistory({ offer_letter_sent_at: at, offer_sends: [later, first] })[0]).toMatch(/^Sent by email/);
  });
});
