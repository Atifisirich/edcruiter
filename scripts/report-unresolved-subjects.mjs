// Read-only. Counts the candidates with no real subject ("Not stated", "Subject pending",
// "General", blank) and, for each, which source could suggest one: the vacancy they applied
// to, their qualification, their CV text or their screening call. Writes nothing.
//
//   node scripts/report-unresolved-subjects.mjs [path/to/store.json]
//
// This mirrors src/lib/subjectSuggest.ts in a simpler form (exact subject words only),
// so the counts are a close estimate. The real suggestions come from the Subjects panel.
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2] || 'data/store.json');
const store = JSON.parse(fs.readFileSync(file, 'utf8'));

const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const UNRESOLVED = new Set(['', 'general', 'general subject', 'general subjects', 'all', 'all subject', 'all subjects', 'any', 'any subject', 'na', 'n a', 'none', 'unknown', 'not stated', 'subject not stated', 'subject pending', 'pending', 'not specified', 'not sure']);
const unresolved = (s) => UNRESOLVED.has(plain(s));

const subjectsSrc = fs.readFileSync(path.resolve('src/lib/subjects.ts'), 'utf8');
const block = subjectsSrc.slice(subjectsSrc.indexOf('VACANCY_SUBJECTS'), subjectsSrc.indexOf('] as const'));
const standard = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]).slice(0);
const ALIASES = { mathematics: ['maths', 'math'], social: ['social science', 'social studies', 'sst'], 'computer science': ['computers', 'computer applications'], 'ict ai': ['ict'] };

const namesOf = (subject) => [plain(subject), ...(ALIASES[plain(subject)] ?? [])];
/** The one subject these texts name, or null when none or several. */
function one(texts, list) {
  const hay = ` ${plain(texts.join(' . '))} `;
  const hits = list.filter((s) => namesOf(s).some((n) => n && hay.includes(` ${n} `)));
  return hits.length === 1 ? hits[0] : null;
}
const exact = (raw, list) => (unresolved(raw) ? '' : list.find((s) => plain(s) === plain(raw)) ?? '');

const jobs = new Map((store.jobs ?? []).map((j) => [j.id, j]));
const calls = store.screeningCalls ?? [];
const schools = new Map((store.schools ?? []).map((s) => [s.id, s]));

const counts = { total_candidates: 0, unresolved: 0, vacancy: 0, qualification: 0, cv: 0, screening_call: 0, no_suggestion: 0 };
const perSchool = new Map();
for (const c of store.candidates ?? []) {
  counts.total_candidates++;
  if (!unresolved(c.applied_subject)) continue;
  counts.unresolved++;
  const list = [...new Set([...standard, ...(schools.get(c.school_id)?.subjects ?? []).filter((s) => !unresolved(s))])];
  const cv = c.resume_text || '';
  const found =
    (c.job_id && exact(jobs.get(c.job_id)?.subject, list) && 'vacancy') ||
    (one([c.qualification, c.prior_org, JSON.stringify(c.education ?? '')], list) && 'qualification') ||
    (one([cv], list) && 'cv') ||
    (one([...calls.filter((k) => k.candidate_id === c.id).flatMap((k) => [k.summary ?? '', ...(k.answers ?? []).map((a) => a.answer)]), ...(c.lead?.answers ?? []).map((a) => a.a)], list) && 'screening_call') ||
    'no_suggestion';
  counts[found]++;
  const row = perSchool.get(c.school_id) ?? { unresolved: 0, with_suggestion: 0 };
  row.unresolved++; if (found !== 'no_suggestion') row.with_suggestion++;
  perSchool.set(c.school_id, row);
}

console.log(`Store: ${file} (read only)`);
console.log(counts);
for (const [id, row] of perSchool) console.log(`  ${schools.get(id)?.name ?? id}: ${row.unresolved} without a subject, ${row.with_suggestion} could be suggested`);
