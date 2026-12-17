import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { readPayFile } from './payGuideImportFile';
import { BAND_PRESETS, bandLabel, bandProblems, buildTable, cleanBands, gradesCell, showAmount, storeAmount } from './payGuideBands';
import { blankRole, type EditRole } from './payGuideEdit';
import { currentRows, templateRows, workbookOf } from './payGuideSheet';

const ctx = { subjects: ['English', 'Maths'], branches: [{ id: 'b1', name: 'Tukkuguda' }], branch: '' };
const bytesOf = (rows: (string | number)[][]) => new Uint8Array(XLSX.write(workbookOf(rows, { instructions: true }), { type: 'buffer', bookType: 'xlsx' }));
const everyYear = BAND_PRESETS[0].bands;
const three = BAND_PRESETS[1].bands;

describe('bands', () => {
  it('labels bands in the form the importer reads', () => {
    expect(everyYear.map(bandLabel)).toEqual(['0-1 years', '1-2 years', '2-3 years', '3-4 years', '4-5 years', '5-6 years', '6+ years']);
  });

  it('accepts presets and says what is wrong with bad bands', () => {
    expect(bandProblems(everyYear)).toEqual([]);
    expect(bandProblems(three)).toEqual([]);
    expect(bandProblems([])).toHaveLength(1);
    expect(bandProblems([{ from_years: 0, to_years: 3 }, { from_years: 2, to_years: null }]).join(' ')).toMatch(/overlap/);
    expect(bandProblems([{ from_years: 0, to_years: null }, { from_years: 2, to_years: 3 }]).join(' ')).toMatch(/last band/);
    expect(bandProblems([{ from_years: 1, to_years: 2 }]).join(' ')).toMatch(/start at 0/);
    expect(cleanBands([{ from_years: 5, to_years: null }, { from_years: 0, to_years: 5 }])).toEqual([{ from_years: 0, to_years: 5 }, { from_years: 5, to_years: null }]);
    expect(cleanBands([{ from_years: 3, to_years: 1 }])).toBeNull();
  });

  it('writes grades the importer reads back', () => {
    expect(gradesCell(['nursery', 'lkg', 'ukg', '1', '2', '3', '8'])).toBe('Nursery, LKG, UKG, 1-3, 8');
  });

  it('shows yearly figures and stores them back as months', () => {
    expect(showAmount('20000', true)).toBe('240000');
    expect(storeAmount('240000', true)).toBe('20000');
    expect(showAmount('20000', false)).toBe('20000');
    expect(showAmount('', true)).toBe('');
  });
});

describe('building the table', () => {
  it('makes one row per job and one level per band, and keeps pay that still fits', () => {
    const old: EditRole = { ...blankRole('b1'), name: 'Primary teacher', grades: ['1', '2'] };
    old.tiers = [
      { from: '0', to: '2', min: '9', ideal: '10', max: '11', auto: false },
      { from: '2', to: '5', min: '19', ideal: '20', max: '21', auto: false },
      { from: '5', to: '', min: '29', ideal: '30', max: '31', auto: false },
    ];
    const out = buildTable([old], [{ key: old.key, name: 'Primary teacher', grades: ['1', '2'], subjects: [] }, { name: 'PGT', grades: ['11', '12'], subjects: ['Maths'] }], [{ from_years: 0, to_years: 2 }, { from_years: 2, to_years: 4 }, { from_years: 4, to_years: null }], 'b1');
    expect(out.roles.map((r) => r.name)).toEqual(['Primary teacher', 'PGT']);
    expect(out.roles[0].tiers.map((t) => t.ideal)).toEqual(['10', '', '']);
    expect(out.roles[1].tiers.map((t) => `${t.from}-${t.to}`)).toEqual(['0-2', '2-4', '4-']);
    expect(out.roles[1].branch).toBe('b1');
    expect(out.cleared).toBe(2);
  });
});

describe('Excel template round trip', () => {
  const jobs = [
    { name: 'Primary teacher', grades: ['1', '2', '3', '4', '5'], subjects: [] },
    { name: 'Pre-primary teacher', grades: ['nursery', 'lkg', 'ukg'], subjects: [] },
    { name: 'PGT Maths', grades: ['11', '12'], subjects: ['Maths'] },
  ];

  it('the empty template has the jobs down the side and a column for each band', () => {
    const rows = templateRows(jobs, everyYear);
    expect(rows[0].slice(0, 3)).toEqual(['Job', 'Grades', 'Subjects']);
    expect(rows[0].slice(3, 10)).toEqual(everyYear.map(bandLabel));
    expect(rows).toHaveLength(4);
    expect(rows[1][0]).toBe('Primary teacher');
  });

  it('a filled template is read back as the same tiers', async () => {
    const rows = templateRows(jobs, everyYear);
    rows.slice(1).forEach((r, j) => everyYear.forEach((_, i) => { r[3 + i] = 15000 + j * 5000 + i * 1000; }));
    const out = await readPayFile(bytesOf(rows), 'template.xlsx', ctx);
    expect(out.error).toBeUndefined();
    expect(out.notes).toEqual([]);
    expect(out.roles.map((r) => r.name)).toEqual(jobs.map((j) => j.name));
    expect(out.roles[0].grades).toEqual(jobs[0].grades);
    expect(out.roles[1].grades).toEqual(jobs[1].grades);
    expect(out.roles[2].subjects).toEqual(['Maths']);
    out.roles.forEach((r, j) => {
      expect(r.tiers.map((t) => [t.from, t.to])).toEqual(everyYear.map((b) => [String(b.from_years), b.to_years === null ? '' : String(b.to_years)]));
      expect(r.tiers.map((t) => Number(t.ideal))).toEqual(everyYear.map((_, i) => 15000 + j * 5000 + i * 1000));
    });
  });

  it('a yearly template is divided by 12 on the way in', async () => {
    const rows = templateRows(jobs.slice(0, 1), three, { yearly: true });
    rows[1][3] = 240000; rows[1][4] = 300000; rows[1][5] = 360000;
    const out = await readPayFile(bytesOf(rows), 'template.xlsx', ctx);
    expect(out.roles[0].tiers.map((t) => t.ideal)).toEqual(['20000', '25000', '30000']);
  });

  it('the current pay guide downloads and reads back to the same tiers, including hand-set lowest and highest', async () => {
    const mk = (name: string, grades: string[], tiers: [string, string, string, string, string][]): EditRole => ({
      ...blankRole('b1'), name, grades, bed: '2000',
      tiers: tiers.map(([from, to, min, ideal, max]) => ({ from, to, min, ideal, max, auto: false })),
    });
    const roles = [
      mk('Primary teacher', ['1', '2', '3', '4', '5'], [['0', '2', '16000', '18000', '21000'], ['2', '5', '20000', '22000', '25000'], ['5', '', '25000', '28000', '33000']]),
      mk('PGT', ['11', '12'], [['0', '2', '30000', '34000', '38000'], ['2', '5', '36000', '40000', '45000'], ['5', '', '44000', '48000', '55000']]),
    ];
    const rows = currentRows(roles, () => 'Tukkuguda', { multiCampus: true });
    expect(rows[1].slice(4 + 1)).toContain('Min');
    const out = await readPayFile(bytesOf(rows), 'current.xlsx', ctx);
    expect(out.error).toBeUndefined();
    expect(out.roles.map((r) => r.branch)).toEqual(['b1', 'b1']);
    out.roles.forEach((r, i) => {
      expect(r.name).toBe(roles[i].name);
      expect(r.bed).toBe('2000');
      expect(r.tiers.map((t) => [t.from, t.to, t.min, t.ideal, t.max])).toEqual(roles[i].tiers.map((t) => [t.from, t.to, t.min, t.ideal, t.max]));
    });
  });

  it('the current pay guide with ordinary ranges uses one cell per band and still reads back', async () => {
    const r = { ...blankRole(''), name: 'Primary teacher', grades: ['1', '2'], tiers: [
      { from: '0', to: '2', min: '16000', ideal: '18000', max: '20500', auto: true },
      { from: '2', to: '', min: '20000', ideal: '22000', max: '25500', auto: true },
    ] };
    const rows = currentRows([r], () => '');
    expect(rows[1].slice(3, 5)).toEqual([18000, 22000]);
    const out = await readPayFile(bytesOf(rows), 'current.xlsx', ctx);
    expect(out.roles[0].tiers.map((t) => t.ideal)).toEqual(['18000', '22000']);
  });
});
