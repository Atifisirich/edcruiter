/**
 * After-fair numbers and the spreadsheet files made from them. Pure: it only
 * counts and formats what it is handed. Who may see which rows is decided by
 * the callers (service.ts for a school, the owner routes for the platform).
 */
import type { Decision } from './types';

export interface TallyRow {
  teacher_id: string;
  decision: Decision;
  checked_in: boolean;
  interviewed: boolean;
  moved: boolean;
}

export interface Tally {
  /** Different teachers who applied. */
  teachers: number;
  /** Applications, a teacher counting once for each vacancy. */
  applications: number;
  checked_in: number;
  interviewed: number;
  not_decided: number;
  shortlisted: number;
  maybe: number;
  not_selected: number;
  moved_to_candidates: number;
}

export function tally(rows: TallyRow[]): Tally {
  const people = (pick: (r: TallyRow) => boolean) => new Set(rows.filter(pick).map((r) => r.teacher_id)).size;
  const decided = (d: Decision) => rows.filter((r) => r.decision === d).length;
  return {
    teachers: people(() => true),
    applications: rows.length,
    checked_in: people((r) => r.checked_in),
    interviewed: people((r) => r.interviewed),
    not_decided: decided('new'),
    shortlisted: decided('shortlisted'),
    maybe: decided('maybe'),
    not_selected: decided('not_selected'),
    moved_to_candidates: rows.filter((r) => r.moved).length,
  };
}

/** One spreadsheet cell. A cell starting with = + - @ would run as a formula in Excel, so it gets a quote in front. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const DECISION_LABEL: Record<Decision, string> = {
  new: 'Not decided', shortlisted: 'Shortlisted', maybe: 'Maybe', not_selected: 'Not selected',
};

export const yesNo = (v: boolean) => (v ? 'Yes' : 'No');
