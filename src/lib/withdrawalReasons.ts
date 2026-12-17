/**
 * Why a teacher pulled out after they had been shortlisted. The school picks one
 * so the reasons can be read at a glance; the note adds the detail. Pure.
 */

export const WITHDRAWAL_REASONS = [
  'Accepted another job',
  'Salary is too low',
  'Location or campus does not suit',
  'Personal or family reason',
  'No longer interested',
  'Could not be reached any more',
  'Other',
] as const;

export type WithdrawalReason = (typeof WITHDRAWAL_REASONS)[number];

/** The sentence kept on the teacher's record: "Accepted another job: joining a school nearer home". */
export function withdrawalNote(kind: string, detail: string): { ok: true; note: string } | { ok: false; error: string } {
  const reason = (WITHDRAWAL_REASONS as readonly string[]).includes(kind) ? kind : '';
  const text = detail.replace(/\s+/g, ' ').trim();
  if (!reason) return { ok: false, error: 'Choose why the teacher withdrew.' };
  if (reason === 'Other' && text.length < 3) return { ok: false, error: 'Write the reason in a few words.' };
  return { ok: true, note: text ? `${reason}: ${text}` : reason };
}
