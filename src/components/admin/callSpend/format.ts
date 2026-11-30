import { addDays } from '@/lib/callBilling';

/** "3 Nov" for an India calendar date (YYYY-MM-DD). */
export function dayText(date: string, withYear = false): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

/** A period's first and last day. Its stored end is the day after the last. */
export function periodText(start: string, end: string): string {
  const last = addDays(end, -1);
  return last === start ? dayText(start, true) : `${dayText(start)} – ${dayText(last, true)}`;
}

export const timeText = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const lengthText = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/** One CSV cell. A value a spreadsheet would run as a formula is kept as text. */
function cell(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  // The byte-order mark makes Excel read names in any script correctly.
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
