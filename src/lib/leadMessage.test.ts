import { describe, expect, it } from 'vitest';
import { personalise } from './leadMessage';
import { reasonGroup, reasonGroups } from './leadLists';

const v = { name: 'Asha Rao', first_name: 'Asha', school: 'Sloka', subject: 'Maths', application_id: 'MAT-1', test_link: 'https://x/l', link_code: 'abc' };

describe('one WhatsApp message for many people', () => {
  it('fills tags from each person and leaves other words alone', () => {
    expect(personalise(['{first_name}', 'Hello {name} from {school}', 'plain', '{unknown}'], v)).toEqual(['Asha', 'Hello Asha Rao from Sloka', 'plain', '{unknown}']);
  });
});

describe('reason groups', () => {
  it('puts reasons that differ only in a detail together', () => {
    expect(reasonGroup('No answer after 3 tries')).toBe('No answer');
    expect(reasonGroup('Asked to be called tomorrow; call-backs used up')).toBe('Asked for a call-back');
    expect(reasonGroup('Moved back by Manish')).toBe('Moved back from Candidates');
    expect(reasonGroup('Could not confirm: B.Ed')).toBe('Could not confirm: B.Ed');
    expect(reasonGroup(undefined)).toBe('No reason given');
  });
  it('counts the groups, largest first', () => {
    expect(reasonGroups([{ reason: 'Moved back by A' }, { reason: 'Moved back by B' }, { reason: 'Could not confirm: B.Ed' }])).toEqual([
      { group: 'Moved back from Candidates', count: 2 },
      { group: 'Could not confirm: B.Ed', count: 1 },
    ]);
  });
});
