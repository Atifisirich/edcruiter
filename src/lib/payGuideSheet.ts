/**
 * The Pay Guide as an Excel sheet: a template pre-filled with the school's own jobs
 * and experience bands, and a download of the pay guide as it stands. Both use the
 * layout the importer reads (payGuideImport.ts): one row per job, one column per
 * band, so what is downloaded can be filled in and uploaded back. Pure apart from
 * the final file write, so the layout is tested without a browser.
 */

import * as XLSX from 'xlsx';
import { autoRange, type EditRole } from './payGuideEdit';
import { bandLabel, bandsOfTiers, gradesCell, type Band } from './payGuideBands';

export type Cell = string | number;
export type SheetRows = Cell[][];

export interface SheetJob {
  name: string;
  grades: string[];
  subjects: string[];
  /** Campus name. Only written when the school has more than one campus. */
  campus?: string;
}

const basisNote = (yearly: boolean) => (yearly ? 'Amounts in rupees per year' : 'Amounts in rupees per month');

/** The empty table for the school's jobs and bands, as rows of cells. */
export function templateRows(jobs: SheetJob[], bands: Band[], opts: { yearly?: boolean; multiCampus?: boolean } = {}): SheetRows {
  const head: Cell[] = ['Job', 'Grades', 'Subjects'];
  if (opts.multiCampus) head.push('Campus');
  head.push(...bands.map(bandLabel), basisNote(!!opts.yearly));
  const rows: SheetRows = [head];
  for (const j of jobs) {
    const row: Cell[] = [j.name, gradesCell(j.grades), j.subjects.join(', ')];
    if (opts.multiCampus) row.push(j.campus ?? '');
    for (let i = 0; i < bands.length; i++) row.push('');
    rows.push(row);
  }
  return rows;
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
const sameAsAuto = (t: { min: string; ideal: string; max: string }) => {
  const [min, ideal, max] = [num(t.min), num(t.ideal), num(t.max)];
  if (![min, ideal, max].every(Number.isFinite)) return true; // nothing to lose
  const r = autoRange(ideal);
  return min === r.min && max === r.max;
};

/** The pay guide as it stands, as rows of cells. A usual pay alone fills a cell; when lowest and highest were set by hand, each band gets Min, Usual and Max columns. */
export function currentRows(roles: EditRole[], branchName: (id: string) => string, opts: { yearly?: boolean; multiCampus?: boolean } = {}): SheetRows {
  const mult = opts.yearly ? 12 : 1;
  const key = (b: Band) => `${b.from_years}|${b.to_years ?? ''}`;
  const bandMap = new Map<string, Band>();
  roles.forEach((r) => bandsOfTiers(r.tiers).forEach((b) => bandMap.set(key(b), b)));
  const bands = [...bandMap.values()].sort((a, b) => a.from_years - b.from_years || (a.to_years ?? Infinity) - (b.to_years ?? Infinity));
  const three = roles.some((r) => r.tiers.some((t) => !sameAsAuto(t)));
  const anyBed = roles.some((r) => r.bed);
  const anyMasters = roles.some((r) => r.masters);

  const head: Cell[] = ['Job', 'Grades', 'Subjects'];
  if (opts.multiCampus) head.push('Campus');
  if (anyBed) head.push('B.Ed top-up');
  if (anyMasters) head.push('M.Ed top-up');
  const lead = head.length;
  bands.forEach((b) => { head.push(bandLabel(b)); if (three) head.push('', ''); });
  head.push(basisNote(!!opts.yearly));
  const rows: SheetRows = [head];
  if (three) {
    const sub: Cell[] = new Array(lead).fill('');
    bands.forEach(() => sub.push('Min', 'Usual', 'Max'));
    rows.push(sub);
  }

  const amount = (v: string): Cell => (v.trim() === '' || !Number.isFinite(Number(v)) ? '' : Math.round(Number(v) * mult));
  for (const r of roles) {
    const row: Cell[] = [r.name, gradesCell(r.grades), r.subjects.join(', ')];
    if (opts.multiCampus) row.push(r.branch ? branchName(r.branch) : 'All');
    if (anyBed) row.push(amount(r.bed));
    if (anyMasters) row.push(amount(r.masters));
    const byBand = new Map(r.tiers.map((t) => [key(bandsOfTiers([t])[0]), t]));
    for (const b of bands) {
      const t = byBand.get(key(b));
      if (three) row.push(t ? amount(t.min) : '', t ? amount(t.ideal) : '', t ? amount(t.max) : '');
      else row.push(t ? amount(t.ideal) : '');
    }
    rows.push(row);
  }
  return rows;
}

const HOW_TO = [
  ['How to fill in this sheet'],
  [''],
  ['1. Go to the sheet called "Pay by experience". Each row is a job. Each column is a band of years of experience.'],
  ['2. Type the pay for each job in each band, as a plain number such as 22000. No rupee sign, no commas needed.'],
  ['3. A cell can also be a range like 22000-26000. Then the lowest and highest are taken from it.'],
  ['4. The amounts are rupees per month, unless the heading at the end of the table says per year. Yearly figures are divided by 12.'],
  ['5. Do not change the headings (Job, Grades, Subjects, and the years). You can add more job rows underneath.'],
  ['6. Save the file, then in Edcruiter press "Bring in a pay sheet" and choose it. You check everything before it is saved.'],
];

/** The Excel workbook for a set of rows, with an instructions sheet when asked. */
export function workbookOf(rows: SheetRows, opts: { instructions?: boolean } = {}): XLSX.WorkBook {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const width = Math.max(...rows.map((r) => r.length));
  sheet['!cols'] = Array.from({ length: width }, (_, i) => ({ wch: i === 0 ? 30 : i < 3 ? 22 : 14 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Pay by experience');
  if (opts.instructions) {
    const how = XLSX.utils.aoa_to_sheet(HOW_TO);
    how['!cols'] = [{ wch: 120 }];
    XLSX.utils.book_append_sheet(book, how, 'How to fill this');
  }
  return book;
}

export function downloadTemplate(jobs: SheetJob[], bands: Band[], opts: { yearly?: boolean; multiCampus?: boolean } = {}) {
  XLSX.writeFile(workbookOf(templateRows(jobs, bands, opts), { instructions: true }), 'Pay_Guide_Template.xlsx');
}

export function downloadCurrent(roles: EditRole[], branchName: (id: string) => string, opts: { yearly?: boolean; multiCampus?: boolean } = {}) {
  XLSX.writeFile(workbookOf(currentRows(roles, branchName, opts), { instructions: true }), 'Pay_Guide_Current.xlsx');
}
